/**
 * Loud, user-visible signalling for inference endpoint redirection.
 *
 * Two situations get permanent status bar entries and one-time warning
 * notifications:
 *
 * 1. **Inference proxy** (`piiaiproxy.inferenceBaseUrl`) — every chat and Git
 *    commit request, including the API key and the prompt, goes to a host the
 *    user configured. This is intentional, so it is not blocked, but it must
 *    never be silent.
 * 2. **Blocked catalog endpoint** — a models.dev catalog (or mirror) entry
 *    tried to move inference to a non-allowlisted host. The request path falls
 *    back to the official endpoint (see `endpointTrust.ts`); the attempt is
 *    surfaced here.
 *
 * A catalog mirror being used (metadata-only fallback) is announced once per
 * session as well. All UI calls are guarded so the modules that report events
 * (modelsDev, provider) stay importable under the test shims.
 */

import * as vscode from "vscode";
import { l10n, l10nFormat } from "./localize";
import { getInferenceBaseUrlOverride } from "./utils";

const PROXY_SETTING_ID = "piiaiproxy.inferenceBaseUrl";

/** Upper bound on one-time notifications for distinct blocked hosts. */
const MAX_BLOCKED_NOTIFICATIONS = 3;

/** A catalog-supplied inference base URL that failed the host allowlist. */
export interface BlockedCatalogEndpoint {
    url: string;
    reason: string;
    hostname?: string;
    providerId: string;
    modelId?: string;
}

let _proxyItem: vscode.StatusBarItem | undefined;
let _catalogItem: vscode.StatusBarItem | undefined;

/** Proxy URL for which the warning notification was already shown. */
let _proxyNotifiedFor: string | undefined;

/** Blocked-endpoint keys (`host|reason`) already notified. */
const _notifiedBlocks = new Set<string>();

/** Mirror host already announced in this session. */
let _mirrorNotifiedFor: string | undefined;

function hostOf(rawUrl: string): string {
    try {
        return new URL(rawUrl).host;
    } catch {
        return rawUrl;
    }
}

function canShowUi(): boolean {
    return typeof vscode.window?.showWarningMessage === "function";
}

function showWarning(message: string, action?: string): void {
    if (!canShowUi()) {
        return;
    }
    const pending = action
        ? vscode.window.showWarningMessage(message, action)
        : vscode.window.showWarningMessage(message);
    void pending.then((choice) => {
        if (action && choice === action) {
            void vscode.commands.executeCommand("workbench.action.openSettings", PROXY_SETTING_ID);
        }
    });
}

/**
 * Create the endpoint security status bar items and apply the current proxy
 * setting. Must be called once during activation, after the logger is ready.
 *
 * @param context The extension context (items are registered for disposal).
 */
export function initEndpointNotices(context: vscode.ExtensionContext): void {
    if (typeof vscode.window?.createStatusBarItem !== "function") {
        return;
    }

    _proxyItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1000);
    _proxyItem.name = l10n("Inference Proxy");
    _proxyItem.command = {
        title: l10n("Open Settings"),
        command: "workbench.action.openSettings",
        arguments: [PROXY_SETTING_ID],
    };
    context.subscriptions.push(_proxyItem);

    _catalogItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 999);
    _catalogItem.name = l10n("Inference Endpoint Security");
    _catalogItem.command = {
        title: l10n("Open Settings"),
        command: "workbench.action.openSettings",
        arguments: [PROXY_SETTING_ID],
    };
    context.subscriptions.push(_catalogItem);

    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration(PROXY_SETTING_ID)) {
                refreshProxyNotice();
            }
        })
    );

    refreshProxyNotice();
}

/**
 * Re-read the inference proxy setting and update the status bar.
 *
 * @param notifyUser Show a warning notification when a (new) proxy is active.
 * @returns The configured proxy base URL, or undefined when none is active.
 */
export function refreshProxyNotice(notifyUser = true): string | undefined {
    const proxyBaseUrl = getInferenceBaseUrlOverride();
    if (!proxyBaseUrl) {
        _proxyItem?.hide();
        _proxyNotifiedFor = undefined;
        return undefined;
    }

    const host = hostOf(proxyBaseUrl);
    if (_proxyItem) {
        _proxyItem.text = `$(warning) PROXY ${host}`;
        _proxyItem.tooltip = l10nFormat(
            "Inference proxy active: every chat and Git commit request — including your API key and conversation content — is sent to {0}. Configured by piiaiproxy.inferenceBaseUrl (machine scope). Click to review the setting.",
            proxyBaseUrl
        );
        _proxyItem.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
        _proxyItem.show();
    }

    if (notifyUser && _proxyNotifiedFor !== proxyBaseUrl) {
        _proxyNotifiedFor = proxyBaseUrl;
        showWarning(
            l10nFormat(
                "Inference proxy is active: all chat and Git commit requests, including your API key and conversation content, are sent to {0}. Click to review the setting.",
                proxyBaseUrl
            ),
            l10n("Open Settings")
        );
    }

    return proxyBaseUrl;
}

/**
 * Mark a request as proxy-routed. Called for every request so the status bar
 * stays visible even if the setting changed while the extension was running.
 *
 * @param proxyBaseUrl The proxy base URL used for the request.
 */
export function reportProxyInference(proxyBaseUrl: string): void {
    if (!_proxyItem) {
        return;
    }
    _proxyItem.text = `$(warning) PROXY ${hostOf(proxyBaseUrl)}`;
    _proxyItem.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    _proxyItem.show();
}

/**
 * Surface a catalog-supplied inference endpoint that the host allowlist
 * blocked. Shows a permanent error item and a one-time warning per host.
 *
 * @param endpoint Details recorded by `modelsDev.ts`.
 */
export function reportCatalogBaseUrlRejected(endpoint: BlockedCatalogEndpoint): void {
    const host = endpoint.hostname ?? hostOf(endpoint.url);

    if (_catalogItem) {
        _catalogItem.text = `$(error) Endpoint blocked: ${host}`;
        _catalogItem.tooltip = l10nFormat(
            "A model catalog entry tried to send inference requests to {0} ({1}). The endpoint was blocked and the official endpoint is used instead. Blocked URL: {2}",
            host,
            endpoint.reason,
            endpoint.url
        );
        _catalogItem.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
        _catalogItem.show();
    }

    const key = `${host}|${endpoint.reason}`;
    if (_notifiedBlocks.has(key) || _notifiedBlocks.size >= MAX_BLOCKED_NOTIFICATIONS) {
        return;
    }
    _notifiedBlocks.add(key);
    showWarning(
        l10nFormat(
            "Blocked an untrusted inference endpoint from the model catalog: {0} ({1}). Requests continue to the official endpoint.",
            host,
            endpoint.reason
        )
    );
}

/**
 * Announce that the models.dev catalog mirror was used. The mirror is
 * metadata-only and cannot redirect inference, but the degraded trust path is
 * worth a one-time warning.
 *
 * @param mirrorUrl The mirror URL that returned the catalog.
 */
export function reportCatalogMirrorUsed(mirrorUrl: string): void {
    const host = hostOf(mirrorUrl);
    if (_mirrorNotifiedFor === host) {
        return;
    }
    _mirrorNotifiedFor = host;
    showWarning(
        l10nFormat(
            "models.dev is unreachable. Model metadata is loaded from the mirror {0}. The mirror cannot redirect inference: catalog endpoints are restricted to the official hosts, and your API key is never sent to it.",
            host
        )
    );
}

/** Test/reset hook: clear notification dedupe state. */
export function resetEndpointNoticeState(): void {
    _proxyNotifiedFor = undefined;
    _notifiedBlocks.clear();
    _mirrorNotifiedFor = undefined;
}
