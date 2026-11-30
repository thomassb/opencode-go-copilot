/**
 * API model list fetcher and catalog adapter.
 *
 * Fetches the models served by the OpenCode Go API
 * (GET https://opencode.ai/zen/go/v1/models) and caches the response with a
 * 1-minute TTL. Falls back to stale cache or an empty list on failure (silent
 * degradation).
 *
 * The control-plane base is fixed rather than resolved from the models.dev
 * catalog: the catalog's "opencode-go" provider API now points at a
 * protocol-specific inference route that has no /models route (#144).
 *
 * The response carries full model metadata (limits, modalities, reasoning
 * capabilities and protocol endpoints). `apiModelToCatalogEntry()` converts a
 * served entry into the models.dev shape so models that models.dev has not
 * published for the provider yet — for example externally enabled models —
 * can be registered as supplemental catalog entries.
 */

import { OFFICIAL_CONTROL_PLANE_BASE_URL } from "./endpoints";
import { logger } from "./logger";
import type { ModelsDevEntry, ReasoningOption } from "./modelsDev";

const CACHE_TTL_MS = 60 * 1000; // 1 minute — short TTL dedupes concurrent startup activations

// ── API response types ──

/** Protocol endpoint advertised by the API for a model. */
export interface ApiModelEndpoint {
    base_url?: string;
    sdk?: {
        aisdk?: string;
    };
}

/** Reasoning capabilities advertised by the API. */
export interface ApiModelReasoning {
    supported?: boolean;
    toggle?: boolean;
    effort?: string[];
    default?: {
        type?: string;
        value?: string;
    };
    budget?: {
        max?: number;
    };
}

/** Capability flags advertised by the API. */
export interface ApiModelCapabilities {
    tools?: {
        supported?: boolean;
    };
    reasoning?: ApiModelReasoning;
    structured_output?: boolean;
    temperature?: boolean;
}

/** Cost block advertised by the API (prices are per 1M tokens). */
export interface ApiModelCost {
    text?: {
        input?: {
            price?: number;
            cache?: {
                read?: number;
            };
        };
        output?: {
            price?: number;
        };
    };
}

/**
 * A single entry from the control-plane `/models` response. Only the fields
 * used for catalog conversion are typed; the API may return more.
 */
export interface ApiModelEntry {
    id: string;
    type?: string;
    name?: string;
    family?: string;
    description?: string;
    knowledge?: string;
    release_date?: string;
    last_updated?: string;
    open_weights?: boolean;
    modalities?: {
        input?: string[];
        output?: string[];
    };
    capabilities?: ApiModelCapabilities;
    limit?: {
        context?: number;
        input?: number;
        output?: number;
    };
    cost?: ApiModelCost;
    api?: Record<string, ApiModelEndpoint>;
    recommended_api?: string;
}

// ── Module-level cache ──
let cachedModels: ApiModelEntry[] | null = null;
let cacheTimestamp = 0;
let lastFetchSuccess = false;

/**
 * Fetch the model list from the API's /models endpoint.
 * The endpoint follows OpenAI /v1/models format but adds provider metadata:
 *   { object: "list", data: [{ id, type, name, limit, capabilities, api, ... }, ...] }
 */
async function fetchApiModelList(apiKey: string): Promise<ApiModelEntry[]> {
    const url = `${OFFICIAL_CONTROL_PLANE_BASE_URL.replace(/\/+$/, "")}/models`;
    try {
        const response = await fetch(url, {
            headers: { Authorization: `Bearer ${apiKey}` },
            signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) {
            throw new Error(`API model list error: [${response.status}] ${response.statusText}`);
        }
        const body = (await response.json()) as { data?: ApiModelEntry[] };
        return (body.data ?? []).filter(
            (model): model is ApiModelEntry => typeof model?.id === "string" && model.id.trim().length > 0
        );
    } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
            logger.warn("apiModelList.fetch.timeout", { url });
            // Throw a regular error so caller's catch block preserves stale cache
            throw new Error(`Request timed out after 10000ms`);
        }
        throw err;
    }
}

/**
 * Get the model entries available via the OpenCode Go API.
 *
 * @param apiKey - The API key for authentication.
 * @returns The served model entries, or the stale cache when the request
 *          fails. Returns an empty array on failure with no cache.
 */
export async function getApiModelEntries(apiKey: string | undefined): Promise<ApiModelEntry[]> {
    const now = Date.now();

    // Use cached result if still fresh
    if (cachedModels !== null && now - cacheTimestamp < CACHE_TTL_MS) {
        return [...cachedModels];
    }

    if (!apiKey) {
        // No API key — use stale cache or return empty
        return cachedModels !== null ? [...cachedModels] : [];
    }

    try {
        const models = await fetchApiModelList(apiKey);
        cachedModels = models;
        cacheTimestamp = now;
        lastFetchSuccess = true;
        return [...models];
    } catch {
        // API call failed — use stale cache if available
        lastFetchSuccess = false;
        return cachedModels !== null ? [...cachedModels] : [];
    }
}

/**
 * Get the list of model IDs available via the OpenCode Go API.
 *
 * @param apiKey - The API key for authentication.
 * @returns A set of model ID strings available on the API server.
 *          Returns an empty set on failure (silent degradation).
 */
export async function getApiModelIds(apiKey: string | undefined): Promise<Set<string>> {
    const models = await getApiModelEntries(apiKey);
    return new Set(models.map((model) => model.id));
}

// ── Catalog conversion ──

/** Chat-capable protocol endpoint keys, in fallback order. */
const CHAT_ENDPOINT_KEYS = [
    "chat-completions",
    "responses",
    "messages",
    "generate-content",
    "interactions",
] as const;

type ChatEndpointKey = (typeof CHAT_ENDPOINT_KEYS)[number];

/**
 * AI SDK package implied by a protocol endpoint when the API does not publish
 * one. `deduceApiModeFromCatalog()` uses this package to select the adapter.
 */
const NPM_BY_ENDPOINT: Record<ChatEndpointKey, string> = {
    "chat-completions": "@ai-sdk/openai-compatible",
    responses: "@ai-sdk/openai",
    messages: "@ai-sdk/anthropic",
    "generate-content": "@ai-sdk/google",
    interactions: "@ai-sdk/google",
};

function isChatEndpointKey(key: string): key is ChatEndpointKey {
    return (CHAT_ENDPOINT_KEYS as readonly string[]).includes(key);
}

function selectChatEndpoint(model: ApiModelEntry): { key?: ChatEndpointKey; endpoint?: ApiModelEndpoint } {
    const api = model.api;
    if (!api) return {};
    const preferred = model.recommended_api;
    if (preferred && isChatEndpointKey(preferred) && api[preferred]) {
        return { key: preferred, endpoint: api[preferred] };
    }
    for (const key of CHAT_ENDPOINT_KEYS) {
        const endpoint = api[key];
        if (endpoint) return { key, endpoint };
    }
    return {};
}

function hasVisionModality(input: string[] | undefined): boolean {
    if (!input) return false;
    return input.some(
        (modality) =>
            modality === "image" ||
            modality === "video" ||
            modality.startsWith("image/") ||
            modality.startsWith("video/")
    );
}

/**
 * Whether an API entry is a chat model the picker can use. Embedding,
 * decision and other non-chat entries are excluded.
 */
export function isChatApiModel(model: ApiModelEntry): boolean {
    return !model.type || model.type === "chat";
}

/**
 * Convert an API model entry into a models.dev provider entry. The catalog
 * lookup consistently prefers real catalog entries, so this is only a
 * supplemental source for models models.dev does not publish yet.
 *
 * @returns The catalog entry, or undefined for non-chat/invalid models.
 */
export function apiModelToCatalogEntry(model: ApiModelEntry): ModelsDevEntry | undefined {
    if (!model.id || !isChatApiModel(model)) return undefined;

    const { key, endpoint } = selectChatEndpoint(model);
    const npm = endpoint?.sdk?.aisdk ?? (key ? NPM_BY_ENDPOINT[key] : undefined);
    const inputModalities = model.modalities?.input;
    const outputModalities = model.modalities?.output;
    const vision = hasVisionModality(inputModalities);

    // Keep toggle before effort so inferSupportsDisablingReasoning() sees the
    // explicit off switch even when the effort list omits "none"/"disabled".
    const reasoning = model.capabilities?.reasoning;
    const effortValues = reasoning?.effort?.filter((value) => typeof value === "string" && value.length > 0);
    const reasoningOptions: ReasoningOption[] = [];
    if (reasoning?.toggle) {
        reasoningOptions.push({ type: "toggle" });
    }
    if (effortValues && effortValues.length > 0) {
        reasoningOptions.push({ type: "effort", values: effortValues });
    }
    if (typeof reasoning?.budget?.max === "number") {
        reasoningOptions.push({ type: "budget_tokens", max: reasoning.budget.max });
    }

    const cost = model.cost?.text;
    return {
        id: model.id,
        name: model.name ?? model.id,
        family: model.family,
        description: model.description,
        reasoning: reasoning?.supported ?? false,
        reasoning_options: reasoningOptions.length > 0 ? reasoningOptions : undefined,
        tool_call: model.capabilities?.tools?.supported ?? true,
        structured_output: model.capabilities?.structured_output,
        temperature: model.capabilities?.temperature ?? true,
        attachment: vision,
        modalities:
            inputModalities || outputModalities
                ? { input: inputModalities, output: outputModalities }
                : undefined,
        limit: model.limit
            ? { context: model.limit.context, input: model.limit.input, output: model.limit.output }
            : undefined,
        release_date: model.release_date,
        last_updated: model.last_updated,
        open_weights: model.open_weights,
        knowledge: model.knowledge,
        default_reasoning_effort: reasoning?.default?.value,
        provider: npm || endpoint?.base_url ? { npm, api: endpoint?.base_url } : undefined,
        cost: {
            cache_read: cost?.input?.cache?.read ?? 0,
            input: cost?.input?.price ?? 0,
            output: cost?.output?.price ?? 0,
        },
    };
}

/**
 * Returns true if the most recent API model list fetch was successful.
 * Used by the model provider to decide whether to apply API-based filtering.
 */
export function isApiFetchSuccessful(): boolean {
    return lastFetchSuccess;
}

/**
 * Clear the cached API model list (for testing / manual refresh).
 */
export function clearApiModelCache(): void {
    cachedModels = null;
    cacheTimestamp = 0;
    lastFetchSuccess = false;
}
