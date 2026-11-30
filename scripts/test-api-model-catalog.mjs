/**
 * API-discovered model catalog checks.
 *
 * Covers the supplemental catalog path used for externally enabled models:
 * `/models` entries are converted into models.dev-shaped entries, registered
 * under the provider, and resolved by the normal catalog pipeline (protocol,
 * limits, reasoning, vision). Non-chat entries stay out of the picker.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const originalLoad = Module._load;
const originalFetch = globalThis.fetch;

const vscodeShim = {
    env: { language: "en", appRoot: "/nonexistent" },
    workspace: { getConfiguration: () => ({ get: (_key, fallback) => fallback }) },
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
    if (request === "vscode") return vscodeShim;
    return originalLoad.call(this, request, parent, isMain);
};

const sampleChatModel = {
    id: "gpt-6.1-sol",
    object: "model",
    type: "chat",
    name: "GPT-6.1 Sol",
    family: "gpt-sol",
    description: "Externally enabled model",
    modalities: {
        input: ["text", "image/png", "application/pdf"],
        output: ["text"],
    },
    capabilities: {
        tools: { supported: true },
        reasoning: {
            supported: true,
            toggle: true,
            effort: ["none", "low", "high"],
            default: { type: "effort", value: "high" },
            budget: { max: 32768 },
        },
        structured_output: true,
        // Deliberately true to prove MODEL_OVERRIDES still wins.
        temperature: true,
    },
    limit: { context: 1050000, input: 922000, output: 128000 },
    cost: {
        text: {
            input: { price: 2, cache: { read: 0.2 } },
            output: { price: 10 },
        },
    },
    api: {
        responses: {
            base_url: "https://opencode.ai/inference/go/openai/v1",
            sdk: { aisdk: "@ai-sdk/openai" },
        },
    },
    recommended_api: "responses",
};

const sampleEmbedding = {
    id: "text-embedding-3-small",
    type: "embedding",
    name: "text-embedding-3-small",
    modalities: { input: ["text"], output: ["embedding"] },
};

const sampleDecision = {
    id: "jev-1.14",
    type: "decision",
    name: "Jev 1.14",
};

try {
    const { logger } = require("../out/logger.js");
    logger.init();

    const apiModelList = require("../out/apiModelList.js");
    const modelsDev = require("../out/modelsDev.js");
    const catalogModels = require("../out/catalogModels.js");

    // ── /models parsing and caching ──
    apiModelList.clearApiModelCache();
    globalThis.fetch = async (url) => {
        assert.equal(String(url), "https://opencode.ai/zen/go/v1/models");
        return new Response(
            JSON.stringify({
                object: "list",
                data: [sampleChatModel, sampleEmbedding, sampleDecision],
            }),
            { status: 200 },
        );
    };

    const entries = await apiModelList.getApiModelEntries("test-key");
    assert.equal(entries.length, 3);
    assert.equal(entries[0].id, "gpt-6.1-sol");

    const ids = await apiModelList.getApiModelIds("test-key");
    assert.equal(ids.has("gpt-6.1-sol"), true);
    assert.equal(ids.has("text-embedding-3-small"), true);

    // ── Non-chat models are excluded ──
    assert.equal(apiModelList.isChatApiModel(sampleEmbedding), false);
    assert.equal(apiModelList.isChatApiModel(sampleDecision), false);
    assert.equal(apiModelList.apiModelToCatalogEntry(sampleEmbedding), undefined);
    assert.equal(apiModelList.apiModelToCatalogEntry(sampleDecision), undefined);

    // ── Conversion + registration ──
    const entry = apiModelList.apiModelToCatalogEntry(sampleChatModel);
    assert.ok(entry);
    assert.equal(entry.id, "gpt-6.1-sol");
    assert.equal(entry.provider?.npm, "@ai-sdk/openai");
    assert.equal(entry.provider?.api, "https://opencode.ai/inference/go/openai/v1");
    assert.equal(entry.default_reasoning_effort, "high");
    assert.deepEqual(entry.reasoning_options, [
        { type: "toggle" },
        { type: "effort", values: ["none", "low", "high"] },
        { type: "budget_tokens", max: 32768 },
    ]);

    modelsDev.clearProviderModelEntries();
    modelsDev.registerProviderModelEntries("opencode-go", [entry]);
    assert.ok(modelsDev.getCatalogProviderModelIds("opencode-go").includes("gpt-6.1-sol"));

    const meta = catalogModels.resolveModelMeta("opencode-go", "gpt-6.1-sol");
    assert.equal(meta.displayName, "GPT-6.1 Sol");
    assert.equal(meta.apiMode, "openai-responses");
    assert.equal(meta.baseUrl, "https://opencode.ai/inference/go/openai/v1/");
    assert.equal(meta.contextLength, 1050000);
    assert.equal(meta.maxOutputTokens, 128000);
    assert.equal(meta.vision, true);
    assert.equal(meta.reasoning, true);
    assert.equal(meta.toolCalling, true);
    assert.deepEqual(meta.supportedReasoningEfforts, ["low", "high"]);
    assert.equal(meta.defaultReasoningEffort, "high");
    assert.equal(meta.thinkingBudget?.max, 32768);
    assert.deepEqual(meta.cost, { cache_read: 0.2, input: 2, output: 10 });
    // Responses models reject temperature; the override wins over the API flag.
    assert.equal(meta.supportsTemperature, false);
    assert.equal(meta.supportsDisablingReasoning, true);

    const info = catalogModels.buildCatalogModelInfo("opencode-go", "gpt-6.1-sol");
    assert.equal(info.id, "gpt-6.1-sol");
    assert.equal(info.name, "GPT-6.1 Sol");
    assert.equal(info.maxInputTokens, 1050000);
    assert.equal(info.maxOutputTokens, 128000);

    // ── The supplemental set is replaced, not appended ──
    modelsDev.registerProviderModelEntries("opencode-go", []);
    assert.equal(modelsDev.getCatalogProviderModelIds("opencode-go").includes("gpt-6.1-sol"), false);

    console.log("api model catalog: ok");
} finally {
    Module._load = originalLoad;
    globalThis.fetch = originalFetch;
}
