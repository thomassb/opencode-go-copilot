import * as vscode from "vscode";
import { CancellationToken, LanguageModelChatInformation, PrepareLanguageModelChatModelOptions } from "vscode";

import { logger } from "./logger";
import {
    apiModelToCatalogEntry,
    clearApiModelCache,
    getApiModelEntries,
    isApiFetchSuccessful,
    isChatApiModel,
} from "./apiModelList";
import {
    clearModelsDevCache,
    clearProviderModelEntries,
    ensureModelsDevLoaded,
    getCatalogProviderModelIds,
    registerProviderModelEntries,
} from "./modelsDev";
import {
    buildCatalogModelInfo,
    getModelTier,
    isModelDeprecated,
    MODEL_TIER_ORDER,
} from "./catalogModels";
import { delay } from "./utils";

const GO_PROVIDER_ID = "opencode-go";

let isUpdatingModelsDev = false;
let lastModelsDevUpdate = 0;
let cachedDiscoveredInfos: LanguageModelChatInformation[] | null = null;

/**
 * Build the full OpenCode Go model list from the catalog.
 *
 * When auto discovery is enabled, the live `/models` response is registered
 * as a supplemental metadata source before the catalog is read. This makes
 * models that models.dev has not published for the provider yet — including
 * externally enabled models — appear in the picker with the protocol, limits
 * and reasoning capabilities advertised by the API. Catalog entries always
 * win when both sources define the same ID.
 *
 * When the API model list is available, models the server does not serve are
 * filtered out (this also drops stale/dirty IDs the API may return, e.g. ones
 * absent from both the catalog and the live response). When the API is
 * unreachable, the full catalog list is returned.
 *
 * IDs listed in `piiaiproxy.extraModels` bypass both filters, so a model the
 * server accepts but does not advertise (or that models.dev has not published
 * yet) can still be selected. Its metadata resolves through the normal catalog
 * chain (provider entry → global entry → defaults).
 */
async function runCatalogPass(secrets: vscode.SecretStorage): Promise<LanguageModelChatInformation[] | null> {
    // The catalog governs model behaviour (apiMode, thinking, vision, context
    // limits) and the API base URL — it must be loaded first.
    await ensureModelsDevLoaded();

    // Optionally discover models from the actual API and register the ones the
    // catalog does not know about yet.
    let apiModelIds: Set<string> | null = null;
    const config = vscode.workspace.getConfiguration();
    const enableAutoDiscovery = config.get<boolean>("piiaiproxy.enableAutoModelDiscovery", true);
    if (enableAutoDiscovery) {
        const apiKey = await secrets.get("piiaiproxy.apiKey");
        const apiModels = await getApiModelEntries(apiKey);
        // A successful empty response clears stale supplemental entries; a
        // failed request with no cache leaves the previous set untouched.
        if (apiModels.length > 0 || isApiFetchSuccessful()) {
            const chatEntries = apiModels.flatMap((model) => {
                if (!isChatApiModel(model)) return [];
                const entry = apiModelToCatalogEntry(model);
                return entry ? [entry] : [];
            });
            registerProviderModelEntries(GO_PROVIDER_ID, chatEntries);
            apiModelIds = new Set(chatEntries.map((entry) => entry.id));
        }
    } else {
        // Auto discovery was disabled after a previous pass; drop the models
        // that only exist because of the live API.
        clearProviderModelEntries(GO_PROVIDER_ID);
    }

    // Read the catalog after registration so API-only models are included.
    const catalogIds = getCatalogProviderModelIds(GO_PROVIDER_ID);
    if (catalogIds.length === 0) {
        logger.info("models.discovery", {
            action: "fallback",
            reason: "catalog_empty_or_failed",
        });
        return null;
    }

    let availableIds = catalogIds;
    if (apiModelIds && apiModelIds.size > 0) {
        availableIds = catalogIds.filter((id) => apiModelIds.has(id));
    }

    // User-pinned extra models are always selectable, even when neither the
    // catalog nor the live API lists them.
    const extraIds = (config.get<string[]>("piiaiproxy.extraModels", []) ?? [])
        .map((id) => String(id).trim())
        .filter(Boolean);
    if (extraIds.length > 0) {
        availableIds = [...new Set([...availableIds, ...extraIds])];
    }

    // Group paid models first, then free models. Stable sort keeps the
    // catalog/API order inside each tier.
    availableIds = [...availableIds].sort(
        (a, b) => MODEL_TIER_ORDER[getModelTier(a)] - MODEL_TIER_ORDER[getModelTier(b)]
    );

    // Drop deprecated models from the picker unless the user opts in to see them
    const showDeprecated = vscode.workspace.getConfiguration().get<boolean>("piiaiproxy.showDeprecatedModels", false);
    const infos = availableIds
        .filter((id) => showDeprecated || !isModelDeprecated(GO_PROVIDER_ID, id))
        .map((id) => buildCatalogModelInfo(GO_PROVIDER_ID, id));

    logger.info("models.discovery", {
        action: "catalog_loaded",
        catalogCount: catalogIds.length,
        apiCount: apiModelIds?.size ?? 0,
        extraCount: extraIds.length,
        availableCount: infos.length,
        ids: infos.map((i) => i.id).join(", "),
    });

    return infos;
}

async function waitForPendingUpdate(token: CancellationToken): Promise<void> {
    while (isUpdatingModelsDev && !token.isCancellationRequested) {
        await delay(200, token);
    }
}

export function resetAutoDiscoveryState(): void {
    isUpdatingModelsDev = false;
    lastModelsDevUpdate = 0;
    cachedDiscoveredInfos = null;
    clearApiModelCache();
    clearModelsDevCache();
    clearProviderModelEntries();
    logger.info("models.discovery", {
        action: "reset",
    });
}

export async function prepareLanguageModelChatInformation(
    options: PrepareLanguageModelChatModelOptions,
    _token: CancellationToken,
    _secrets: vscode.SecretStorage
): Promise<LanguageModelChatInformation[]> {
    if (_token.isCancellationRequested) {
        return cachedDiscoveredInfos ?? [];
    }

    const config = vscode.workspace.getConfiguration();
    const updateInterval = config.get<number>("piiaiproxy.modelsDevUpdateInterval", 60 * 1000);
    const now = Date.now();

    // ── Catalog Pass ──
    if (isUpdatingModelsDev) {
        await waitForPendingUpdate(_token);
    } else if (now - lastModelsDevUpdate >= updateInterval) {
        isUpdatingModelsDev = true;
        try {
            if (!_token.isCancellationRequested) {
                const discovered = await runCatalogPass(_secrets);
                if (discovered) {
                    cachedDiscoveredInfos = discovered;
                    lastModelsDevUpdate = Date.now();
                }
            }
        } catch (error) {
            logger.error("models.discovery", {
                action: "error",
                error: error instanceof Error ? error.message : String(error),
            });
        } finally {
            isUpdatingModelsDev = false;
        }
    }

    return cachedDiscoveredInfos ? [...cachedDiscoveredInfos] : [];
}