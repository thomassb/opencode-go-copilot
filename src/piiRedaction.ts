import * as vscode from "vscode";
import { logger } from "./logger";
import { buildPiiBodyPreview, recordPiiRedactions } from "./piiDashboard";
import { sanitizePiiPayload, type PiiRedactionOptions } from "./piiSanitizer";
import { piiTokenVault } from "./piiTokens";
import { getKnownSecretValues, maybeRefreshKnownSecretValues } from "./secretFiles";

export interface PiiRedactionContext {
    modelId: string;
    apiMode: string;
    /** Workspace or folder name the request came from. */
    project?: string;
    /** Primary workspace folder path, shown as a tooltip in the dashboard. */
    projectPath?: string;
    /** Session label derived from the conversation's first user message. */
    openingMessage?: string;
}

function getPiiRedactionOptions(): PiiRedactionOptions {
    const config = vscode.workspace.getConfiguration();
    return {
        enabled: config.get<boolean>("piiaiproxy.enablePiiRedaction", true),
        replacement: config.get<string>("piiaiproxy.piiRedactionReplacement", "<REDACTED>"),
        customPatterns: config.get<string[]>("piiaiproxy.piiRedactionCustomPatterns", []),
        knownSecrets: getKnownSecretValues(),
        tokenize: config.get<boolean>("piiaiproxy.enablePiiTokenization", true),
        vault: piiTokenVault,
    };
}

/** Minimum gap between private-key notifications so an alert loop cannot spam. */
const PRIVATE_KEY_ALERT_COOLDOWN_MS = 60_000;

let _lastPrivateKeyAlertAt = 0;

/**
 * Raise the private-key alarm: an error-level log every time, plus a visible
 * error notification (throttled) that links straight to the dashboard.
 * The key material itself is never logged or shown.
 */
function alertPrivateKeyDetected(context: PiiRedactionContext): void {
    logger.error("request.piiPrivateKey", {
        modelId: context.modelId,
        apiMode: context.apiMode,
        project: context.project,
        openingMessage: context.openingMessage,
    });

    const now = Date.now();
    if (now - _lastPrivateKeyAlertAt < PRIVATE_KEY_ALERT_COOLDOWN_MS) {
        return;
    }
    _lastPrivateKeyAlertAt = now;

    void vscode.window.showErrorMessage(
        "OpenCodeGo: a PRIVATE KEY was found in an outbound request. It was redacted before leaving VS Code — open the PII dashboard to see where it came from.",
        "Open PII Dashboard"
    ).then((choice) => {
        if (choice === "Open PII Dashboard") {
            void vscode.commands.executeCommand("piiaiproxy.openPiiDashboard");
        }
    });
}

/**
 * Redact an outbound request payload before it is serialised.
 *
 * Every attempt is logged: clean scans at debug level and actual redactions
 * at info level. Redactions, their surrounding context and a truncated copy of
 * the redacted payload are recorded for the dashboard and status bar.
 */
export function redactOutboundRequestPayload<T>(payload: T, context: PiiRedactionContext): T {
    maybeRefreshKnownSecretValues();
    const options = getPiiRedactionOptions();
    const result = sanitizePiiPayload(payload, options);

    logger.debug("request.piiScan", {
        modelId: context.modelId,
        apiMode: context.apiMode,
        project: context.project,
        openingMessage: context.openingMessage,
        enabled: options.enabled,
        tokenize: options.tokenize === true,
        redactionCount: result.redactionCount,
        tokenizedCount: result.tokenizedCount,
        tokenVaultSize: piiTokenVault.size,
        findings: result.findings,
    });

    if (result.tokenizedCount > 0) {
        logger.debug("request.piiTokenized", {
            modelId: context.modelId,
            apiMode: context.apiMode,
            tokenizedCount: result.tokenizedCount,
            tokenVaultSize: piiTokenVault.size,
        });
    }

    if (result.privateKeyDetected) {
        alertPrivateKeyDetected(context);
    }

    if (result.redactionCount > 0) {
        logger.info("request.piiRedacted", {
            modelId: context.modelId,
            apiMode: context.apiMode,
            project: context.project,
            openingMessage: context.openingMessage,
            redactionCount: result.redactionCount,
            findings: result.findings,
        });
        recordPiiRedactions(
            context.modelId,
            context.apiMode,
            result.findings,
            result.redactionCount,
            {
                bodyPreview: buildPiiBodyPreview(result.value),
                replacement: options.replacement,
                openingMessage: context.openingMessage,
                privateKeyDetected: result.privateKeyDetected,
            }
        );
    }

    return result.value;
}
