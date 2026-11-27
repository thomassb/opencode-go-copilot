import * as vscode from "vscode";
import { logger } from "./logger";
import { recordPiiRedactions } from "./piiDashboard";
import { sanitizePiiPayload, type PiiRedactionOptions } from "./piiSanitizer";

export interface PiiRedactionContext {
    modelId: string;
    apiMode: string;
}

function getPiiRedactionOptions(): PiiRedactionOptions {
    const config = vscode.workspace.getConfiguration();
    return {
        enabled: config.get<boolean>("piiaiproxy.enablePiiRedaction", true),
        replacement: config.get<string>("piiaiproxy.piiRedactionReplacement", "<REDACTED>"),
        customPatterns: config.get<string[]>("piiaiproxy.piiRedactionCustomPatterns", []),
    };
}

/**
 * Sanitize an outbound request payload before it is serialized.
 *
 * Every attempt is logged: clean scans at debug level and actual redactions
 * at info level. Redactions are also recorded for the dashboard and status bar.
 */
export function redactOutboundRequestPayload<T>(payload: T, context: PiiRedactionContext): T {
    const options = getPiiRedactionOptions();
    const result = sanitizePiiPayload(payload, options);

    logger.debug("request.piiScan", {
        modelId: context.modelId,
        apiMode: context.apiMode,
        enabled: options.enabled,
        redactionCount: result.redactionCount,
        findings: result.findings,
    });

    if (result.redactionCount > 0) {
        logger.info("request.piiRedacted", {
            modelId: context.modelId,
            apiMode: context.apiMode,
            redactionCount: result.redactionCount,
            findings: result.findings,
        });
        recordPiiRedactions(context.modelId, context.apiMode, result.findings, result.redactionCount);
    }

    return result.value;
}
