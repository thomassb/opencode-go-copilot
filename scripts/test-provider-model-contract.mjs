import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const originalLoad = Module._load;

const vscodeShim = {
    env: { language: "en" },
    workspace: {
        getConfiguration: () => ({ get: (_key, fallback) => fallback }),
    },
};

Module._load = function (request, parent, isMain) {
    if (request === "vscode") {
        return vscodeShim;
    }
    return originalLoad.call(this, request, parent, isMain);
};

try {
    const { buildCatalogModelInfo, getModelTier } = require("../out/catalogModels.js");

    // Tier classification used for paid-first picker grouping.
    assert.equal(getModelTier("beam-free"), "free");
    assert.equal(getModelTier("hy4-flash-free"), "free");
    assert.equal(getModelTier("glm-5.3"), "paid");
    assert.equal(getModelTier("gpt-6.1-sol"), "paid");

    for (const modelId of ["glm-5.3", "qwen3.8-max", "claude-haiku-5-5"]) {
        const modelInfo = buildCatalogModelInfo("opencode-go", modelId);

        assert.equal(modelInfo.id, modelId);
        assert.equal(modelInfo.isUserSelectable, true);
        assert.ok(modelInfo.maxInputTokens > 0);
        assert.ok(modelInfo.maxOutputTokens > 0);
        assert.equal(typeof modelInfo.family, "string");
        assert.equal(typeof modelInfo.detail, "string");
        assert.ok(modelInfo.category);
        assert.equal(typeof modelInfo.category.label, "string");
        assert.equal(typeof modelInfo.category.order, "number");
        assert.equal(typeof modelInfo.capabilities.toolCalling, "boolean");
        assert.equal(modelInfo.capabilities.imageInput, true);
        assert.equal(modelInfo.id.includes("/"), false);
    }

    const freeInfo = buildCatalogModelInfo("opencode-go", "beam-free");
    assert.equal(freeInfo.detail, "Free");
    assert.equal(freeInfo.category.label, "Free models");
    assert.equal(freeInfo.category.order, 1);

    const paidInfo = buildCatalogModelInfo("opencode-go", "glm-5.3");
    assert.equal(paidInfo.detail, "Paid");
    assert.equal(paidInfo.category.label, "Paid models");
    assert.equal(paidInfo.category.order, 0);

    console.log("provider model contract: ok");
} finally {
    Module._load = originalLoad;
}
