#!/usr/bin/env node

/**
 * Live integration test: every offered OpenCode Go model must answer.
 *
 * Enumerates the models the extension would show in the picker (models.dev
 * catalogue, filtered by the API model list when it is reachable), then sends
 * one minimal streamed chat request per model through the same protocol
 * adapter the extension uses (OpenAI Chat, OpenAI Responses, Anthropic or
 * Google) and fails when a model produces no text.
 *
 * Requires an API key (the key is only ever sent to the configured inference
 * base URL):
 *
 *   OPENCODE_API_KEY=... node scripts/test-all-models-live.mjs
 *   node scripts/test-all-models-live.mjs --api-key ...
 *
 * Options:
 *   --api-key <key>       API key (default: $OPENCODE_API_KEY)
 *   --only <a,b,...>      Only these exact model IDs
 *   --filter <text>       Only model IDs containing <text>
 *   --include-deprecated  Also test models the picker hides as deprecated
 *   --concurrency <n>     Parallel requests (default: 3)
 *   --timeout-ms <n>      Per-request timeout (default: 120000)
 *   --max-tokens <n>      Output cap per request (default: 16384 Anthropic, 8192 others)
 *   --base-url <url>      Override the inference base URL (e.g. a local mock)
 *   --dry-run             Build and print every request without sending it
 *   --no-retry            Disable the retry wrapper
 *   --help                Show this help
 *
 * Exit codes: 0 — every tested model answered; 1 — a model failed, or the API
 * key is missing outside --dry-run.
 */

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const originalLoad = Module._load;

// ── Minimal VS Code runtime shim ──
// The adapters only need the response-part classes and a configuration reader;
// no real extension host is involved.

class DataPart {
    constructor(data, mimeType) {
        this.data = data;
        if (mimeType !== undefined) this.mimeType = mimeType;
    }
}
class TextPart {
    constructor(value) {
        this.value = value;
    }
}
class ThinkingPart {
    constructor(value, id) {
        this.value = value;
        this.id = id;
    }
}
class ToolCallPart {
    constructor(callId, name, input) {
        this.callId = callId;
        this.name = name;
        this.input = input;
    }
}
class ToolResultPart {
    constructor(callId, content) {
        this.callId = callId;
        this.content = content;
    }
}

const vscodeShim = {
    LanguageModelDataPart: DataPart,
    LanguageModelTextPart: TextPart,
    LanguageModelThinkingPart: ThinkingPart,
    LanguageModelToolCallPart: ToolCallPart,
    LanguageModelToolResultPart: ToolResultPart,
    LanguageModelChatMessageRole: { User: 1, Assistant: 2 },
    LanguageModelChatToolMode: { Auto: 1, Required: 2 },
    extensions: { getExtension: () => undefined },
    version: "test",
    env: { language: "en", appRoot: "/nonexistent" },
    Uri: { parse: (value) => ({ toString: () => value, fsPath: value }) },
    workspace: {
        getConfiguration: () => ({ get: (_key, fallback) => fallback }),
        fs: { readFile: async () => new Uint8Array() },
    },
    window: {
        createOutputChannel: () => ({
            debug() {},
            info() {},
            warn() {},
            error() {},
            dispose() {},
        }),
    },
};

Module._load = function (request, parent, isMain) {
    if (request === "vscode") {
        return vscodeShim;
    }
    return originalLoad.call(this, request, parent, isMain);
};

const loadCompiled = (relativePath) => require(`../out/${relativePath}`);

const PROMPT = "Reply with the single word OK and nothing else.";
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_TIMEOUT_MS = 120_000;
const ANTHROPIC_DEFAULT_MAX_TOKENS = 16_384;
const OTHER_DEFAULT_MAX_TOKENS = 8_192;
const PREVIEW_CHARS = 120;

const HELP = `Live test: every OpenCode Go model must return a response.

Usage:
  node scripts/test-all-models-live.mjs [options]

Options:
  --api-key <key>       API key (default: $OPENCODE_API_KEY)
  --only <a,b,...>      Only these exact model IDs
  --filter <text>       Only model IDs containing <text>
  --include-deprecated  Also test models the picker hides as deprecated
  --concurrency <n>     Parallel requests (default: ${DEFAULT_CONCURRENCY})
  --timeout-ms <n>      Per-request timeout (default: ${DEFAULT_TIMEOUT_MS})
  --max-tokens <n>      Output cap per request (default: 16384 Anthropic, 8192 others)
  --base-url <url>      Override the inference base URL (e.g. a local mock)
  --dry-run             Build and print every request without sending it
  --no-retry            Disable the retry wrapper
  --help                Show this help
`;

// ── CLI parsing ──

function parseArgs(argv) {
    const args = {
        apiKey: undefined,
        only: [],
        filter: undefined,
        includeDeprecated: false,
        concurrency: DEFAULT_CONCURRENCY,
        timeoutMs: DEFAULT_TIMEOUT_MS,
        maxTokens: undefined,
        baseUrl: undefined,
        dryRun: false,
        retry: true,
        help: false,
    };

    for (let i = 0; i < argv.length; i++) {
        const raw = argv[i];
        let name = raw;
        let inlineValue;
        if (raw.startsWith("--")) {
            const eq = raw.indexOf("=");
            if (eq > 0) {
                name = raw.slice(0, eq);
                inlineValue = raw.slice(eq + 1);
            }
        }
        const value = () => {
            if (inlineValue !== undefined) return inlineValue;
            const next = argv[++i];
            if (next === undefined) throw new Error(`missing value for ${name}`);
            return next;
        };

        switch (name) {
            case "--api-key":
                args.apiKey = value();
                break;
            case "--only":
                args.only.push(...value().split(",").map((id) => id.trim()).filter(Boolean));
                break;
            case "--filter":
                args.filter = value();
                break;
            case "--include-deprecated":
                args.includeDeprecated = true;
                break;
            case "--concurrency": {
                const parsed = Number(value());
                if (!Number.isInteger(parsed) || parsed < 1) throw new Error("--concurrency must be a positive integer");
                args.concurrency = parsed;
                break;
            }
            case "--timeout-ms": {
                const parsed = Number(value());
                if (!Number.isFinite(parsed) || parsed <= 0) throw new Error("--timeout-ms must be a positive number");
                args.timeoutMs = parsed;
                break;
            }
            case "--max-tokens": {
                const parsed = Number(value());
                if (!Number.isInteger(parsed) || parsed < 1) throw new Error("--max-tokens must be a positive integer");
                args.maxTokens = parsed;
                break;
            }
            case "--base-url":
                args.baseUrl = value();
                break;
            case "--dry-run":
                args.dryRun = true;
                break;
            case "--no-retry":
                args.retry = false;
                break;
            case "--help":
            case "-h":
                args.help = true;
                break;
            default:
                throw new Error(`unknown option: ${raw}`);
        }
    }

    return args;
}

// ── Helpers ──

/** User-facing selection/configuration error: print the message without a stack. */
class CliError extends Error {}

function countNonWhitespace(text) {
    let count = 0;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch !== " " && ch !== "\n" && ch !== "\r" && ch !== "\t") count++;
    }
    return count;
}

function oneLine(text, max = PREVIEW_CHARS) {
    const flattened = String(text).replace(/\s+/g, " ").trim();
    return flattened.length > max ? `${flattened.slice(0, max)}…` : flattened;
}

function truncate(text, max) {
    return text.length > max ? `${text.slice(0, max)}…` : text;
}

function pad(text, width) {
    return text.length >= width ? text : text + " ".repeat(width - text.length);
}

function formatDuration(ms) {
    return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

async function runPool(items, concurrency, worker) {
    const results = new Array(items.length);
    let cursor = 0;
    const workerCount = Math.min(concurrency, items.length);

    await Promise.all(
        Array.from({ length: workerCount }, async () => {
            while (true) {
                const index = cursor++;
                if (index >= items.length) return;
                results[index] = await worker(items[index], index);
            }
        })
    );

    return results;
}

// ── Request construction ──

/**
 * Build the URL, body and adapter for one model, mirroring the provider's
 * request paths. Throws when the model config cannot produce a valid request.
 */
async function buildModelRequest(modelId, options, deps) {
    const { resolveModelMeta, getCatalogModelConfig, validateBaseUrl } = deps;
    const { AnthropicApi, GoogleApi, OpenaiApi, ResponsesApi } = deps;

    const meta = resolveModelMeta("opencode-go", modelId);
    const config = getCatalogModelConfig(modelId);
    const apiMode = config.apiMode ?? "openai";
    const baseUrl = options.baseUrl || config.baseUrl;

    const baseUrlError = validateBaseUrl(baseUrl);
    if (baseUrlError) {
        throw new Error(`invalid base URL "${baseUrl}": ${baseUrlError}`);
    }

    // Keep the probe cheap: cap generation, and switch thinking off whenever
    // the model allows it. Always/adaptive-thinking models get their lowest
    // supported effort instead.
    const outputCap = options.maxTokens ?? (apiMode === "anthropic" ? ANTHROPIC_DEFAULT_MAX_TOKENS : OTHER_DEFAULT_MAX_TOKENS);
    const um = { ...config };
    um.max_completion_tokens = Math.min(config.max_completion_tokens ?? outputCap, outputCap);
    um.include_reasoning_in_request = false;
    if (meta.thinkingMode === "switchable") {
        um.enable_thinking = false;
        um.reasoning_effort = undefined;
    } else {
        um.enable_thinking = true;
        if (meta.supportedReasoningEfforts.length > 0) {
            um.reasoning_effort = meta.supportedReasoningEfforts[0];
        }
    }

    const messages = [
        {
            role: vscodeShim.LanguageModelChatMessageRole.User,
            content: [new TextPart(PROMPT)],
        },
    ];
    const modelConfig = { includeReasoningInRequest: false, vision: false };
    const normalizedBase = baseUrl.replace(/\/+$/, "");
    let url;
    let body;
    let adapter;

    switch (apiMode) {
        case "anthropic": {
            adapter = new AnthropicApi(modelId);
            const converted = await adapter.convertMessages(messages, modelConfig);
            body = adapter.prepareRequestBody(
                { model: modelId, messages: converted, stream: true },
                um,
                undefined
            );
            url = normalizedBase.endsWith("/v1")
                ? `${normalizedBase}/messages`
                : `${normalizedBase}/v1/messages`;
            break;
        }
        case "google": {
            adapter = new GoogleApi(modelId);
            const contents = await adapter.convertMessages(messages, modelConfig);
            body = adapter.prepareRequestBody({ contents }, um, undefined);
            url = `${normalizedBase}/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`;
            break;
        }
        case "openai-responses": {
            adapter = new ResponsesApi(modelId);
            const input = await adapter.convertMessages(messages, modelConfig);
            body = adapter.prepareRequestBody(
                { model: modelId, input, stream: true, store: false },
                um,
                undefined
            );
            url = `${normalizedBase}/responses`;
            break;
        }
        case "openai": {
            adapter = new OpenaiApi(modelId);
            const converted = await adapter.convertMessages(messages, modelConfig);
            body = adapter.prepareRequestBody(
                {
                    model: modelId,
                    messages: converted,
                    stream: true,
                    stream_options: { include_usage: true },
                },
                um,
                undefined
            );
            url = `${normalizedBase}/chat/completions`;
            break;
        }
        default:
            throw new Error(`unsupported apiMode "${apiMode}"`);
    }

    // Fail here rather than at the network call when the adapter produced
    // nothing usable (e.g. an empty message list).
    const serialized = JSON.stringify(body);
    if (!serialized || serialized === "{}") {
        throw new Error("request body is empty");
    }
    if (apiMode === "anthropic" && !(body.max_tokens > 0)) {
        throw new Error("Anthropic request body has no max_tokens");
    }
    if (apiMode === "openai" && !Array.isArray(body.messages)) {
        throw new Error("OpenAI request body has no messages");
    }
    if (apiMode === "openai-responses" && !Array.isArray(body.input)) {
        throw new Error("Responses request body has no input");
    }
    if (apiMode === "google" && !Array.isArray(body.contents)) {
        throw new Error("Google request body has no contents");
    }

    return { meta, apiMode, url, body, adapter };
}

// ── Live request ──

async function sendModelRequest(modelId, options, deps) {
    const { CommonApi, executeWithRetry } = deps;
    const built = await buildModelRequest(modelId, options, deps);
    const { apiMode, url, body, adapter } = built;

    const headers = CommonApi.prepareHeaders(options.apiKey, apiMode);
    const token = {
        isCancellationRequested: false,
        onCancellationRequested: () => ({ dispose() {} }),
    };

    let textChars = 0;
    let textNonWhitespace = 0;
    let thinkingChars = 0;
    let thinkingNonWhitespace = 0;
    let toolCalls = 0;
    let preview = "";
    let thinkingPreview = "";

    const progress = {
        report(part) {
            if (part instanceof TextPart) {
                const text = Array.isArray(part.value) ? part.value.join("") : String(part.value ?? "");
                textChars += text.length;
                textNonWhitespace += countNonWhitespace(text);
                if (preview.length < PREVIEW_CHARS) {
                    preview += text;
                }
            } else if (part instanceof ThinkingPart) {
                const text = Array.isArray(part.value) ? part.value.join("") : String(part.value ?? "");
                thinkingChars += text.length;
                thinkingNonWhitespace += countNonWhitespace(text);
                if (thinkingPreview.length < PREVIEW_CHARS) {
                    thinkingPreview += text;
                }
            } else if (part instanceof ToolCallPart) {
                toolCalls++;
            }
        },
    };

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, options.timeoutMs);

    const started = Date.now();
    try {
        const response = await executeWithRetry(async () => {
            const res = await fetch(url, {
                method: "POST",
                headers,
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            if (!res.ok) {
                const errorText = await res.text().catch(() => "");
                throw new Error(
                    `HTTP [${res.status}] ${res.statusText}${errorText ? `\n${truncate(errorText, 2000)}` : ""}\nURL: ${url}`
                );
            }
            return res;
        }, options.retryConfig);

        if (!response.body) {
            throw new Error("response has no body");
        }

        await adapter.processStreamingResponse(response.body, progress, token);
    } catch (err) {
        if (timedOut) {
            throw new Error(`timed out after ${options.timeoutMs}ms`);
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }

    const elapsedMs = Date.now() - started;

    if (textNonWhitespace === 0 && toolCalls === 0) {
        let details;
        if (thinkingNonWhitespace > 0) {
            details = ` (stream produced ${thinkingChars} characters of thinking but no answer text` +
                `${thinkingPreview ? `: "${oneLine(thinkingPreview)}"` : ""})`;
        } else if (textChars > 0) {
            details = ` (stream produced ${textChars} characters of whitespace-only text)`;
        } else {
            details = " (stream produced no output parts)";
        }
        throw new Error(`no response text${details}`);
    }

    return {
        modelId,
        apiMode,
        ok: true,
        elapsedMs,
        textChars,
        textNonWhitespace,
        thinkingChars,
        toolCalls,
        preview: oneLine(preview),
    };
}

// ── Model selection ──

async function selectModels(args, deps) {
    const {
        ensureModelsDevLoaded,
        getCatalogProviderModelIds,
        getApiModelEntries,
        isApiFetchSuccessful,
        isChatApiModel,
        apiModelToCatalogEntry,
        registerProviderModelEntries,
        isModelDeprecated,
    } = deps;

    await ensureModelsDevLoaded();

    // Register models advertised by the live API but missing from the catalog
    // before reading the catalogue, so externally enabled models are testable.
    let apiIds = null;
    if (args.apiKey) {
        const apiModels = await getApiModelEntries(args.apiKey);
        if (apiModels.length > 0 || isApiFetchSuccessful()) {
            const chatEntries = apiModels.flatMap((model) => {
                if (!isChatApiModel(model)) return [];
                const entry = apiModelToCatalogEntry(model);
                return entry ? [entry] : [];
            });
            registerProviderModelEntries("opencode-go", chatEntries);
            apiIds = new Set(chatEntries.map((entry) => entry.id));
        }
    }

    const catalogueIds = [...new Set(getCatalogProviderModelIds("opencode-go"))];
    if (catalogueIds.length === 0) {
        throw new CliError("the models.dev catalogue has no opencode-go models (and the hardcoded fallback is empty)");
    }

    let candidates = catalogueIds;
    if (args.apiKey) {
        if (apiIds && apiIds.size > 0) {
            const before = candidates;
            candidates = candidates.filter((id) => apiIds.has(id));
            console.log(`API model list: ${apiIds.size} ID(s); catalogue: ${catalogueIds.length}; offered: ${candidates.length}`);
            const dropped = before.filter((id) => !candidates.includes(id));
            if (dropped.length > 0) {
                console.log(`Not offered by the API (skipped): ${dropped.join(", ")}`);
            }
        } else {
            console.warn("API model list unavailable — testing the full catalogue instead");
        }
    } else {
        console.log("No API key supplied — model list filtering disabled");
    }

    if (args.only.length > 0) {
        const wanted = new Set(args.only);
        const unknown = args.only.filter((id) => !catalogueIds.includes(id));
        if (unknown.length > 0) {
            throw new CliError(`unknown model ID(s): ${unknown.join(", ")}`);
        }
        const notOffered = args.only.filter((id) => !candidates.includes(id));
        if (notOffered.length > 0) {
            console.warn(`not in the API model list, skipping: ${notOffered.join(", ")}`);
        }
        candidates = candidates.filter((id) => wanted.has(id));
    }
    if (args.filter) {
        const needle = args.filter.toLowerCase();
        candidates = candidates.filter((id) => id.toLowerCase().includes(needle));
    }

    const deprecatedSkipped = args.includeDeprecated
        ? []
        : candidates.filter((id) => isModelDeprecated("opencode-go", id));
    let ids = args.includeDeprecated
        ? candidates
        : candidates.filter((id) => !isModelDeprecated("opencode-go", id));

    ids = [...new Set(ids)].sort();
    if (ids.length === 0) {
        if (deprecatedSkipped.length > 0) {
            throw new CliError(
                `the selected model(s) are hidden as deprecated: ${deprecatedSkipped.join(", ")} (use --include-deprecated)`
            );
        }
        throw new CliError("no models selected");
    }

    return { ids, deprecatedSkipped };
}

// ── Main ──

async function main() {
    let args;
    try {
        args = parseArgs(process.argv.slice(2));
    } catch (err) {
        console.error(`Argument error: ${err.message}\n\n${HELP}`);
        return 1;
    }

    if (args.help) {
        console.log(HELP);
        return 0;
    }

    args.apiKey = args.apiKey ?? process.env.OPENCODE_API_KEY ?? "";
    if (!args.apiKey && !args.dryRun) {
        console.error("Missing API key: set OPENCODE_API_KEY or pass --api-key (or use --dry-run).\n");
        console.error(HELP);
        return 1;
    }

    const { logger } = loadCompiled("logger.js");
    logger.init();

    const modelsDev = loadCompiled("modelsDev.js");
    const catalogModels = loadCompiled("catalogModels.js");
    const utils = loadCompiled("utils.js");
    const deps = {
        ensureModelsDevLoaded: modelsDev.ensureModelsDevLoaded,
        getCatalogProviderModelIds: modelsDev.getCatalogProviderModelIds,
        resolveModelMeta: catalogModels.resolveModelMeta,
        getCatalogModelConfig: catalogModels.getCatalogModelConfig,
        isModelDeprecated: catalogModels.isModelDeprecated,
        getApiModelEntries: loadCompiled("apiModelList.js").getApiModelEntries,
        isApiFetchSuccessful: loadCompiled("apiModelList.js").isApiFetchSuccessful,
        isChatApiModel: loadCompiled("apiModelList.js").isChatApiModel,
        apiModelToCatalogEntry: loadCompiled("apiModelList.js").apiModelToCatalogEntry,
        registerProviderModelEntries: modelsDev.registerProviderModelEntries,
        createRetryConfig: utils.createRetryConfig,
        executeWithRetry: utils.executeWithRetry,
        validateBaseUrl: utils.validateBaseUrl,
        CommonApi: loadCompiled("commonApi.js").CommonApi,
        OpenaiApi: loadCompiled("openai/openaiApi.js").OpenaiApi,
        ResponsesApi: loadCompiled("openai/responsesApi.js").ResponsesApi,
        AnthropicApi: loadCompiled("anthropic/anthropicApi.js").AnthropicApi,
        GoogleApi: loadCompiled("google/googleApi.js").GoogleApi,
    };

    const retryConfig = deps.createRetryConfig();
    retryConfig.enabled = args.retry;
    args.retryConfig = retryConfig;

    const { ids, deprecatedSkipped } = await selectModels(args, deps);

    console.log(
        `Testing ${ids.length} model(s)${deprecatedSkipped.length > 0 ? ` (${deprecatedSkipped.length} deprecated skipped)` : ""}` +
        `${args.dryRun ? " [dry run]" : ""} with concurrency ${args.concurrency}\n`
    );

    if (args.dryRun) {
        let failed = 0;
        for (let i = 0; i < ids.length; i++) {
            const modelId = ids[i];
            const label = `[${String(i + 1).padStart(2)}/${ids.length}]`;
            try {
                const built = await buildModelRequest(modelId, args, deps);
                const bodyKeys = Object.keys(built.body).join(",");
                console.log(
                    `${label} ${pad(modelId, 32)} ${pad(built.apiMode, 16)} thinking=${pad(built.meta.thinkingMode, 10)} POST ${built.url}  (${bodyKeys})`
                );
            } catch (err) {
                failed++;
                console.error(`${label} ${pad(modelId, 32)} FAIL  ${oneLine(err instanceof Error ? err.message : String(err))}`);
            }
        }
        console.log(`\nDry run complete: ${ids.length - failed} request(s) built, ${failed} failure(s).`);
        return failed > 0 ? 1 : 0;
    }

    const results = await runPool(ids, args.concurrency, async (modelId, index) => {
        const label = `[${String(index + 1).padStart(2)}/${ids.length}]`;
        let apiMode = "openai";
        try {
            apiMode = deps.getCatalogModelConfig(modelId).apiMode ?? "openai";
        } catch {
            // The request builder reports the real error below.
        }
        const started = Date.now();
        try {
            const result = await sendModelRequest(modelId, args, deps);
            console.log(
                `${label} ${pad(modelId, 32)} ${pad(result.apiMode, 16)} ok   ${pad(formatDuration(result.elapsedMs), 7)}` +
                ` text=${result.textNonWhitespace}` +
                `${result.thinkingChars > 0 ? ` thinking=${result.thinkingNonWhitespace}` : ""}` +
                `${result.toolCalls > 0 ? ` tools=${result.toolCalls}` : ""}` +
                `${result.preview ? `  "${result.preview}"` : ""}`
            );
            return result;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            // Keep the live progress line short; the full error is printed in the summary.
            console.error(
                `${label} ${pad(modelId, 32)} ${pad(apiMode, 16)} FAIL ${formatDuration(Date.now() - started)} ${oneLine(message, 160)}`
            );
            return { modelId, ok: false, error: message };
        }
    });

    const failed = results.filter((result) => !result.ok);
    const passed = results.length - failed.length;

    console.log("\n=== Summary ===");
    console.log(`Models tested: ${results.length}`);
    if (deprecatedSkipped.length > 0) {
        console.log(`Deprecated skipped: ${deprecatedSkipped.length} (${deprecatedSkipped.join(", ")})`);
    }
    console.log(`Passed: ${passed}`);
    console.log(`Failed: ${failed.length}`);

    if (failed.length > 0) {
        console.log("\nFailures:");
        for (const result of failed) {
            console.log(`\n- ${result.modelId}\n${result.error}`);
        }
    }

    return failed.length > 0 ? 1 : 0;
}

main()
    .then((code) => {
        Module._load = originalLoad;
        process.exitCode = code;
    })
    .catch((err) => {
        Module._load = originalLoad;
        if (err instanceof CliError) {
            console.error(`Error: ${err.message}`);
        } else {
            console.error(err instanceof Error ? err.stack ?? err.message : err);
        }
        process.exitCode = 1;
    });
