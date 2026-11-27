import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const originalLoad = Module._load;

// requestUsageLog.ts has no runtime VS Code dependency, but its type-only
// import chain does, so keep the same shim as the other script tests.
const vscodeShim = {
    window: {
        createOutputChannel: () => ({
            debug() {},
            info() {},
            warn() {},
            error() {},
            dispose() {},
        }),
    },
    workspace: { getConfiguration: () => ({ get: (_key, fallback) => fallback }) },
};

Module._load = function (request, parent, isMain) {
    if (request === "vscode") return vscodeShim;
    return originalLoad.call(this, request, parent, isMain);
};

try {
    const {
        computeCacheHitRate,
        formatCacheHitRate,
        buildRequestUsageLog,
        computeTokensPerSecond,
        formatTokensPerSecond,
    } = require("../out/requestUsageLog.js");

    // --- computeCacheHitRate: normal cases ---------------------------------
    assert.equal(computeCacheHitRate({ promptTokens: 1000, completionTokens: 10, cacheHitTokens: 834 }), 83.4);
    assert.equal(computeCacheHitRate({ promptTokens: 100, completionTokens: 1, cacheHitTokens: 100 }), 100);
    assert.equal(computeCacheHitRate({ promptTokens: 100, completionTokens: 1, cacheHitTokens: 0 }), 0);
    // 1/3 -> 33.333...% is reported rounded to one decimal place
    assert.equal(computeCacheHitRate({ promptTokens: 3, completionTokens: 1, cacheHitTokens: 1 }), 33.3);

    // --- computeCacheHitRate: missing cache field -> null (not NaN) --------
    assert.equal(computeCacheHitRate({ promptTokens: 500, completionTokens: 5 }), null);
    assert.equal(computeCacheHitRate(undefined), null);
    assert.equal(computeCacheHitRate({ promptTokens: 0, completionTokens: 0, cacheHitTokens: 0 }), null);
    assert.equal(computeCacheHitRate({ promptTokens: -10, completionTokens: 0, cacheHitTokens: 5 }), null);
    assert.equal(
        computeCacheHitRate({ promptTokens: Number.NaN, completionTokens: 0, cacheHitTokens: 1 }),
        null,
    );
    assert.equal(
        computeCacheHitRate({ promptTokens: Number.POSITIVE_INFINITY, completionTokens: 0, cacheHitTokens: 1 }),
        null,
    );
    assert.equal(
        computeCacheHitRate({ promptTokens: 100, completionTokens: 0, cacheHitTokens: Number.NaN }),
        null,
    );
    assert.equal(computeCacheHitRate({ promptTokens: 100, completionTokens: 0, cacheHitTokens: -1 }), null);

    // --- computeCacheHitRate: cacheHit > input is clamped, never > 100 -----
    assert.equal(computeCacheHitRate({ promptTokens: 100, completionTokens: 1, cacheHitTokens: 150 }), 100);
    assert.equal(computeCacheHitRate({ promptTokens: 1, completionTokens: 1, cacheHitTokens: 1e9 }), 100);

    // --- formatting: one decimal place, no NaN/Infinity --------------------
    assert.equal(formatCacheHitRate(83.4), "83.4");
    assert.equal(formatCacheHitRate(100 / 3), "33.3");
    assert.equal(formatCacheHitRate(0), "0.0");
    assert.equal(formatCacheHitRate(100), "100.0");

    // --- computeTokensPerSecond: valid, rounded to one decimal -------------
    assert.equal(computeTokensPerSecond(42, 1000), 42);
    assert.equal(computeTokensPerSecond(42, 1234), 34);
    assert.equal(computeTokensPerSecond(50, 333), 150.2);
    assert.equal(computeTokensPerSecond(0, 1000), 0);
    // --- computeTokensPerSecond: invalid inputs -> null, never NaN ---------
    assert.equal(computeTokensPerSecond(undefined, 1000), null);
    assert.equal(computeTokensPerSecond(42, undefined), null);
    assert.equal(computeTokensPerSecond(42, 0), null);
    assert.equal(computeTokensPerSecond(42, -1), null);
    assert.equal(computeTokensPerSecond(-1, 1000), null);
    assert.equal(computeTokensPerSecond(Number.NaN, 1000), null);
    assert.equal(computeTokensPerSecond(42, Number.POSITIVE_INFINITY), null);
    assert.equal(computeTokensPerSecond(Number.POSITIVE_INFINITY, 1000), null);
    // --- formatting: one decimal place -------------------------------------
    assert.equal(formatTokensPerSecond(42), "42.0");
    assert.equal(formatTokensPerSecond(34.06), "34.1");
    assert.equal(formatTokensPerSecond(0), "0.0");

    // --- buildRequestUsageLog: streamed usage ------------------------------
    const streamed = buildRequestUsageLog(
        {
            promptTokens: 1000,
            completionTokens: 42,
            cacheHitTokens: 834,
            cacheMissTokens: 166,
        },
        {
            modelId: "deepseek-v4-flash",
            durationMs: 1234,
            usageSource: "stream",
            timeToFirstTokenMs: 234,
            generationDurationMs: 1000,
        },
    );
    assert.deepEqual(streamed, {
        modelId: "deepseek-v4-flash",
        durationMs: 1234,
        timeToFirstTokenMs: 234,
        generationDurationMs: 1000,
        inputTokens: 1000,
        cachedTokens: 834,
        cacheMissTokens: 166,
        outputTokens: 42,
        outputTokensPerSecond: 34,
        generationTokensPerSecond: 42,
        cacheHitRate: 83.4,
        cacheHitRateText: "83.4%",
        usageSource: "stream",
    });

    // --- buildRequestUsageLog: no cache fields -> explicit "n/a" -----------
    const noCache = buildRequestUsageLog(
        { promptTokens: 700, completionTokens: 7 },
        { modelId: "glm-5", durationMs: 10, usageSource: "stream" },
    );
    assert.equal(noCache.cacheHitRate, null);
    assert.equal(noCache.cacheHitRateText, "n/a");
    assert.equal(noCache.cachedTokens, null);
    assert.equal(noCache.cacheMissTokens, null);
    assert.equal(noCache.inputTokens, 700);
    assert.equal(noCache.outputTokens, 7);

    // --- buildRequestUsageLog: no usage at all (failed request) ------------
    const none = buildRequestUsageLog(undefined, { modelId: "glm-5", durationMs: 5, usageSource: "none" });
    assert.equal(none.inputTokens, null);
    assert.equal(none.outputTokens, null);
    assert.equal(none.cacheHitRate, null);
    assert.equal(none.cacheHitRateText, "n/a");
    assert.equal(none.usageSource, "none");
    assert.equal(none.timeToFirstTokenMs, null);
    assert.equal(none.generationDurationMs, null);
    assert.equal(none.outputTokensPerSecond, null);
    assert.equal(none.generationTokensPerSecond, null);

    // --- buildRequestUsageLog: estimated fallback has no cache data --------
    const estimated = buildRequestUsageLog(
        { promptTokens: 300, completionTokens: 20 },
        { modelId: "glm-5", durationMs: 77, usageSource: "estimated" },
    );
    assert.equal(estimated.usageSource, "estimated");
    assert.equal(estimated.cacheHitRateText, "n/a");
    // 20 tokens over 77ms -> ~259.7 tok/s end-to-end, no generation window
    assert.equal(estimated.outputTokensPerSecond, 259.7);
    assert.equal(estimated.generationTokensPerSecond, null);
    assert.equal(JSON.stringify(estimated).includes("NaN"), false);
    assert.equal(JSON.stringify(estimated).includes("Infinity"), false);

    // --- buildRequestUsageLog: promptTokens=0 must not produce NaN ---------
    const zeroInput = buildRequestUsageLog(
        { promptTokens: 0, completionTokens: 0, cacheHitTokens: 0 },
        { modelId: "glm-5", durationMs: 1, usageSource: "stream" },
    );
    assert.equal(zeroInput.cacheHitRate, null);
    assert.equal(zeroInput.cacheHitRateText, "n/a");

    console.log("[test-request-usage-log] all assertions passed");
} catch (e) {
    console.error("[test-request-usage-log] failed:", e);
    process.exit(1);
}
