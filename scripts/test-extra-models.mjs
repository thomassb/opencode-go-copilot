/**
 * Extra-model picker checks.
 *
 * `piiaiproxy.extraModels` must surface models that neither the catalog's
 * provider section nor the live `/models` response lists (e.g. an externally
 * enabled model). Metadata resolves from the global catalog entry, and the
 * normal API-availability filter must stay in place for everything else.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const originalLoad = Module._load;
const originalFetch = globalThis.fetch;

const EXTRA_MODEL_ID = "gpt-6.1-sol";

const configValues = {
    "piiaiproxy.extraModels": [EXTRA_MODEL_ID, "  "],
    "piiaiproxy.enableAutoModelDiscovery": true,
    "piiaiproxy.showDeprecatedModels": false,
};

const vscodeShim = {
    env: { language: "en", appRoot: "/nonexistent" },
    workspace: {
        getConfiguration: () => ({
            get: (key, fallback) => (key in configValues ? configValues[key] : fallback),
        }),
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
    if (request === "vscode") return vscodeShim;
    return originalLoad.call(this, request, parent, isMain);
};

const catalog = {
    models: {
        "openai/gpt-6.1-sol": {
            id: "openai/gpt-6.1-sol",
            name: "GPT-6.1 Sol",
            family: "gpt-sol",
            reasoning: true,
            reasoning_options: [{ type: "effort", values: ["low", "medium", "high"] }],
            tool_call: true,
            temperature: false,
            attachment: true,
            modalities: { input: ["text", "image"], output: ["text"] },
            limit: { context: 1050000, output: 128000 },
            cost: { input: 2, output: 10, cache_read: 0.2 },
        },
    },
    providers: {
        "opencode-go": {
            id: "opencode-go",
            api: "https://opencode.ai/inference/go/openai/v1",
            name: "OpenCode Go",
            npm: "@ai-sdk/openai-compatible",
            models: {
                "glm-5.3": {
                    id: "glm-5.3",
                    name: "GLM-5.3",
                    reasoning: true,
                    tool_call: true,
                    limit: { context: 1000000, output: 131072 },
                },
            },
        },
    },
};

const apiModels = {
    object: "list",
    data: [{ id: "glm-5.3", type: "chat", name: "GLM-5.3" }],
};

globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes("models.dev")) {
        return new Response(JSON.stringify(catalog), { status: 200 });
    }
    if (target.includes("/zen/go/v1/models")) {
        return new Response(JSON.stringify(apiModels), { status: 200 });
    }
    throw new Error(`unexpected fetch: ${target}`);
};

try {
    const { logger } = require("../out/logger.js");
    logger.init();

    const { resetAutoDiscoveryState, prepareLanguageModelChatInformation } = require("../out/provideModel.js");
    const { resolveModelMeta } = require("../out/catalogModels.js");

    resetAutoDiscoveryState();
    const infos = await prepareLanguageModelChatInformation(
        { silent: true },
        { isCancellationRequested: false },
        { get: async () => "test-key" }
    );

    const ids = infos.map((info) => info.id);
    assert.ok(ids.includes("glm-5.3"), "API-listed model missing");
    assert.ok(ids.includes(EXTRA_MODEL_ID), "extra model must bypass the API filter");

    const sol = infos.find((info) => info.id === EXTRA_MODEL_ID);
    assert.equal(sol.name, "GPT-6.1 Sol");
    assert.equal(sol.detail, "Paid");
    assert.equal(sol.maxInputTokens, 1050000);
    assert.equal(sol.maxOutputTokens, 128000);
    assert.equal(sol.capabilities.imageInput, true);

    const meta = resolveModelMeta("opencode-go", EXTRA_MODEL_ID);
    assert.equal(meta.displayName, "GPT-6.1 Sol");
    assert.equal(meta.contextLength, 1050000);
    assert.equal(meta.maxOutputTokens, 128000);
    assert.equal(meta.vision, true);
    // Provider adapter is openai-compatible; the global entry only supplies metadata.
    assert.equal(meta.apiMode, "openai");
    // MODEL_OVERRIDES wins over the catalog for temperature.
    assert.equal(meta.supportsTemperature, false);
    assert.deepEqual(meta.supportedReasoningEfforts, ["low", "medium", "high"]);

    // Models absent from both the catalog and the API stay hidden.
    assert.equal(ids.includes("qwen3.8-max"), false);

    console.log("extra models: ok");
} finally {
    Module._load = originalLoad;
    globalThis.fetch = originalFetch;
}
