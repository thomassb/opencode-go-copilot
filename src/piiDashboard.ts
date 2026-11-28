import * as vscode from "vscode";
import type { PiiFinding } from "./piiSanitizer";
import { PII_TOKEN_PATTERN_SOURCE } from "./piiTokens";
import { getKnownSecretValues, getSecretFileStatuses, onSecretFilesChanged } from "./secretFiles";
import { openSecretFilesMonitor } from "./secretFilesView";

export interface PiiRedactionEvent {
    timestamp: string;
    modelId: string;
    apiMode: string;
    redactionCount: number;
    findings: PiiFinding[];
    /** Redacted request payload snapshot (truncated), for context in the dashboard. */
    bodyPreview?: string;
    /** Placeholder used for this request, so excerpts can highlight the hit. */
    replacement?: string;
    /**
     * Opening user message of the conversation.
     *
     * VS Code gives chat providers no session title or session id, so this is
     * the closest stable label. It is redacted before being stored.
     */
    openingMessage?: string;
    /** Legacy field from earlier builds; still read for stored events. */
    sessionTitle?: string;
    /**
     * Set when the request contained a PEM private-key header. Kept so the
     * status bar and dashboard can keep showing the alarm.
     */
    privateKeyDetected?: boolean;
}

/** Optional extras recorded alongside a redaction event. */
export interface PiiRedactionMeta {
    bodyPreview?: string;
    replacement?: string;
    openingMessage?: string;
    privateKeyDetected?: boolean;
}

const STATE_KEY = "piiaiproxy.piiRedactionEvents";
const MAX_EVENTS = 100;
/** Safety valve so a few huge requests cannot bloat `workspaceState`. */
const MAX_TOTAL_CHARS = 1_000_000;
/** Inline base64 payloads are collapsed so one screenshot cannot fill a preview. */
const DATA_URI_PATTERN = /data:([^;,"'\s]+);base64,[A-Za-z0-9+/=]+/g;
const MAX_BODY_PREVIEW_CHARS = 2000;

let _state: vscode.Memento | undefined;
let _events: PiiRedactionEvent[] = [];
let _statusBarItem: vscode.StatusBarItem | undefined;
let _panel: vscode.WebviewPanel | undefined;

function refreshStatusBar(): void {
    if (!_statusBarItem) return;
    const total = _events.reduce((sum, event) => sum + event.redactionCount, 0);
    const incident = _events.some((event) => event.privateKeyDetected);
    _statusBarItem.text = incident
        ? `$(shield) PII ${total} $(alert)`
        : `$(shield) PII ${total}`;
    _statusBarItem.backgroundColor = incident
        ? new vscode.ThemeColor("statusBarItem.errorBackground")
        : undefined;
    const requests = `${_events.length} request${_events.length === 1 ? "" : "s"}`;
    const redactions = `${total} redaction${total === 1 ? "" : "s"}`;
    const { files, valueCount } = secretFilesSummary();
    const secrets = files === 0
        ? "No secret files monitored"
        : `${files} secret file${files === 1 ? "" : "s"}, ${valueCount} monitored value${valueCount === 1 ? "" : "s"}`;
    const lines = [`${redactions} across ${requests}`, secrets];
    if (incident) {
        lines.push("⚠ A PRIVATE KEY was found in an outbound request and redacted — click to open the dashboard");
    }
    _statusBarItem.tooltip = lines.join("\n");
}

/**
 * Build a truncated JSON snapshot of the already-redacted request payload.
 * Inline image data is summarised so a preview stays readable.
 */
export function buildPiiBodyPreview(value: unknown): string | undefined {
    try {
        const json = JSON.stringify(value);
        if (!json) return undefined;
        const compact = json.replace(DATA_URI_PATTERN, "data:$1;base64,<omitted>");
        return compact.length > MAX_BODY_PREVIEW_CHARS
            ? `${compact.slice(0, MAX_BODY_PREVIEW_CHARS)}\n… (truncated)`
            : compact;
    } catch {
        return undefined;
    }
}

async function persist(): Promise<void> {
    await _state?.update(STATE_KEY, _events);
}

export function initPiiDashboard(context: vscode.ExtensionContext): vscode.StatusBarItem {
    _state = context.workspaceState;
    const persisted = context.workspaceState.get<PiiRedactionEvent[]>(STATE_KEY, []);
    _events = persisted.slice(-MAX_EVENTS);
    // Earlier builds stored history globally; drop that copy so the dashboard
    // is scoped to this workspace only.
    void context.globalState.update(STATE_KEY, undefined);

    _statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
    _statusBarItem.name = "PII Redaction";
    _statusBarItem.command = "piiaiproxy.openPiiDashboard";
    context.subscriptions.push(_statusBarItem);
    context.subscriptions.push(onSecretFilesChanged(() => {
        refreshStatusBar();
        void _panel?.webview.postMessage({ type: "secretFiles", state: secretFilesSummary() });
    }));
    refreshStatusBar();
    _statusBarItem.show();
    return _statusBarItem;
}

/** Counts shown in the dashboard's secret-file row (never the values). */
function secretFilesSummary(): { files: number; valueCount: number } {
    return {
        files: getSecretFileStatuses().length,
        valueCount: getKnownSecretValues().length,
    };
}

export function recordPiiRedactions(
    modelId: string,
    apiMode: string,
    findings: PiiFinding[],
    redactionCount: number,
    meta: PiiRedactionMeta = {}
): void {
    if (redactionCount <= 0 || findings.length === 0) return;
    _events.push({
        timestamp: new Date().toISOString(),
        modelId,
        apiMode,
        redactionCount,
        findings,
        ...(meta.bodyPreview ? { bodyPreview: meta.bodyPreview } : {}),
        ...(meta.replacement ? { replacement: meta.replacement } : {}),
        ...(meta.openingMessage ? { openingMessage: meta.openingMessage } : {}),
        ...(meta.privateKeyDetected ? { privateKeyDetected: true } : {}),
    });
    if (_events.length > MAX_EVENTS) {
        _events = _events.slice(-MAX_EVENTS);
    }
    trimToBudget();
    refreshStatusBar();
    void persist();
    if (_panel) {
        void _panel.webview.postMessage({ type: "update", events: _events });
    }
}

/** Drop the oldest events once the stored history outgrows the size budget. */
function trimToBudget(): void {
    let total = 0;
    for (let index = _events.length - 1; index >= 0; index--) {
        total += JSON.stringify(_events[index]).length;
        if (total > MAX_TOTAL_CHARS) {
            _events = _events.slice(index + 1);
            return;
        }
    }
}

function getDashboardHtml(): string {
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    const eventsJson = JSON.stringify(_events).replace(/</g, "\\u003c");
    const secretFilesJson = JSON.stringify(secretFilesSummary()).replace(/</g, "\\u003c");
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
body { font-family: var(--vscode-font-family); color: var(--vscode-editor-foreground); background: var(--vscode-editor-background); padding: 16px; }
h1 { font-size: 20px; margin-bottom: 4px; } h2 { font-size: 15px; margin-top: 20px; } h3 { font-size: 13px; margin: 14px 0 6px; }
.summary { display:flex; gap:12px; margin:16px 0; }
.card { border:1px solid var(--vscode-panel-border); border-radius:6px; padding:12px; min-width:150px; }
.card strong { display:block; font-size:24px; }
table { border-collapse:collapse; width:100%; } th,td { text-align:left; border-bottom:1px solid var(--vscode-panel-border); padding:8px; vertical-align:top; }
th { color: var(--vscode-descriptionForeground); font-weight:600; font-size:12px; }
.path { font-family:var(--vscode-editor-font-family); color:var(--vscode-textLink-foreground); }
.empty { color:var(--vscode-descriptionForeground); }
.hint { color:var(--vscode-descriptionForeground); font-size:12px; }
button { background:var(--vscode-button-background); color:var(--vscode-button-foreground); border:0; padding:6px 10px; cursor:pointer; }
button.secondary { background:var(--vscode-button-secondaryBackground); color:var(--vscode-button-secondaryForeground); }
.actions { display:flex; gap:8px; align-items:center; margin:8px 0; }
details.request { border:1px solid var(--vscode-panel-border); border-radius:6px; margin:8px 0; padding:0 12px; }
details.request[open] { padding-bottom:12px; }
details.request > summary { cursor:pointer; padding:10px 0; display:grid; grid-template-columns: 170px 100px minmax(110px, 1.2fr) 100px minmax(160px, 2fr); gap:12px; align-items:baseline; }
summary .muted, .muted { color:var(--vscode-descriptionForeground); font-size:12px; }
ul.contexts { margin:0; padding-left:16px; }
ul.contexts li { margin:2px 0; word-break:break-word; }
pre { background:var(--vscode-textCodeBlock-background); padding:10px; overflow:auto; max-height:320px; white-space:pre-wrap; word-break:break-word; font-family:var(--vscode-editor-font-family); font-size:12px; }
.message { margin:2px 0 10px; }
.message .label { color:var(--vscode-descriptionForeground); font-size:11px; text-transform:uppercase; letter-spacing:.04em; }
mark { background:var(--vscode-editor-findMatchHighlightBackground); color:inherit; padding:0 2px; border-radius:2px; }
.incident { border:1px solid var(--vscode-inputValidation-errorBorder, #be1100); background:var(--vscode-inputValidation-errorBackground, #5a1d1d); color:var(--vscode-errorForeground, #f48771); padding:10px 12px; border-radius:6px; margin:12px 0; font-weight:600; }
.incident-badge { color:var(--vscode-errorForeground, #f48771); font-weight:700; font-size:11px; letter-spacing:.04em; }
</style>
</head>
<body>
<h1>PII Redaction Dashboard</h1>
<div id="incident" class="incident" hidden></div>
<div class="summary">
  <div class="card"><strong id="requestCount">0</strong>affected requests</div>
  <div class="card"><strong id="redactionCount">0</strong>redactions</div>
  <div class="card"><strong id="categoryCount">0</strong>categories</div>
</div>
<div class="actions">
  <button id="clear">Clear history</button>
  <button id="secretFiles" class="secondary">Secret files…</button>
  <span class="hint" id="secretSummary"></span>
</div>
<h2>Requests</h2>
<p class="hint">Each row is one request. Expand it to see where each hit sat inside its message (highlighted), plus the redacted request body. History is kept per workspace. Only masked samples and the already-redacted payload are stored; original values are never saved.</p>
<div id="requests"></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
let events = ${eventsJson};
let secretState = ${secretFilesJson};
const openRequests = new Set();
let lastSignature = "";
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function requestKey(event) {
  return event.timestamp + '|' + event.apiMode + '|' + event.modelId;
}
function highlight(value, replacement) {
  const text = String(value);
  const placeholder = replacement || "<REDACTED>";
  let html = escapeHtml(text);
  if (placeholder) {
    html = html.split(escapeHtml(placeholder)).join('<mark>' + escapeHtml(placeholder) + '</mark>');
  }
  // Tokenized redactions carry one synthetic token per value instead of the
  // fixed placeholder; highlight them too so the dashboard stays readable.
  return html.replace(new RegExp("${PII_TOKEN_PATTERN_SOURCE}", "gi"), match => '<mark>' + match + '</mark>');
}
function renderMessage(finding, replacement) {
  if (finding.messageExcerpt) {
    return '<div class="message"><div class="label">Message (redacted)</div><pre>' + highlight(finding.messageExcerpt, replacement) + '</pre></div>';
  }
  if (finding.contexts && finding.contexts.length) {
    return '<div class="message"><div class="label">Context (redacted)</div><pre>' + finding.contexts.map(context => highlight(context, replacement)).join("\\n") + '</pre></div>';
  }
  return '<div class="message"><span class="muted">No captured text: this event was recorded before excerpts were stored. New detections show the redacted message with the hit highlighted.</span></div>';
}
function renderRequest(event) {
  const replacement = event.replacement || "<REDACTED>";
  const categories = [...new Set(event.findings.map(finding => finding.category))];
  const rows = event.findings.map((finding, index) =>
    '<tr><td>' + (index + 1) + '</td>' +
    '<td>' + escapeHtml(finding.category) + '</td>' +
    '<td class="path">' + escapeHtml(finding.path || '(text content)') + '</td>' +
    '<td class="path">' + escapeHtml(finding.sample || '') + '</td>' +
    '<td>' + finding.count + '</td></tr>' +
    '<tr class="finding-detail"><td></td><td colspan="4">' + renderMessage(finding, replacement) + '</td></tr>'
  ).join("");
  const table = '<table><thead><tr><th>#</th><th>Category</th><th>Request path</th><th>Masked match</th><th>Count</th></tr></thead><tbody>' + rows + '</tbody></table>';
  const body = event.bodyPreview
    ? '<h3>Request body (redacted)</h3><pre>' + highlight(event.bodyPreview, replacement) + '</pre>'
    : '';
  const redactionLabel = event.redactionCount + ' redaction' + (event.redactionCount === 1 ? '' : 's') +
    (event.privateKeyDetected ? ' <span class="incident-badge">PRIVATE KEY</span>' : '');
  const key = requestKey(event);
  const opening = event.openingMessage || event.sessionTitle;
  const openingCell = opening
    ? '<span title="' + escapeHtml(categories.join(', ')) + '">' + escapeHtml(opening) + '</span>'
    : '<span class="muted" title="' + escapeHtml(categories.join(', ')) + '">(no opening message captured)</span>';
  return '<details class="request" data-key="' + escapeHtml(key) + '"' + (openRequests.has(key) ? ' open' : '') + '><summary>' +
    '<span>' + escapeHtml(new Date(event.timestamp).toLocaleString()) + '</span>' +
    '<span>' + escapeHtml(event.apiMode) + '</span>' +
    '<span>' + escapeHtml(event.modelId) + '</span>' +
    '<span>' + redactionLabel + '</span>' +
    openingCell +
    '</summary>' + table + body + '</details>';
}
function render() {
  const requestCount = events.length;
  const redactionCount = events.reduce((sum, event) => sum + event.redactionCount, 0);
  const categories = new Set(events.flatMap(event => event.findings.map(finding => finding.category)));
  const incident = events.find(event => event.privateKeyDetected);
  const incidentBanner = document.querySelector("#incident");
  if (incident) {
    incidentBanner.hidden = false;
    incidentBanner.textContent = "⚠ PRIVATE KEY detected in an outbound request on " +
      new Date(incident.timestamp).toLocaleString() +
      " — it was redacted before leaving VS Code.";
  } else {
    incidentBanner.hidden = true;
    incidentBanner.textContent = "";
  }
  document.querySelector("#requestCount").textContent = requestCount;
  document.querySelector("#redactionCount").textContent = redactionCount;
  document.querySelector("#categoryCount").textContent = categories.size;
  const container = document.querySelector("#requests");
  if (!events.length) {
    lastSignature = "";
    container.innerHTML = '<p class="empty">No PII or secrets have been found.</p>';
    return;
  }
  const signature = events.length + '|' + events[events.length - 1].timestamp;
  if (signature === lastSignature) return;
  lastSignature = signature;
  const scrollY = window.scrollY;
  container.innerHTML = events.slice().reverse().map(renderRequest).join("");
  window.scrollTo(0, scrollY);
}
document.addEventListener("toggle", (event) => {
  const element = event.target;
  if (!element || !element.classList || !element.classList.contains("request")) return;
  const key = element.dataset.key;
  if (element.open) openRequests.add(key);
  else openRequests.delete(key);
}, true);
function renderSecretSummary() {
  const files = secretState.files;
  const values = secretState.valueCount;
  document.querySelector("#secretSummary").textContent = files === 0
    ? "No secret files monitored yet."
    : files + " secret file" + (files === 1 ? "" : "s") + " · " + values + " monitored value" + (values === 1 ? "" : "s");
}
document.querySelector("#clear").addEventListener("click", () => vscode.postMessage({type:"clear"}));
document.querySelector("#secretFiles").addEventListener("click", () => vscode.postMessage({type:"openSecretFiles"}));
window.addEventListener("message", event => {
  if (event.data.type === "update") { events = event.data.events; render(); }
  if (event.data.type === "cleared") { events = []; openRequests.clear(); lastSignature = ""; render(); }
  if (event.data.type === "secretFiles") { secretState = event.data.state; renderSecretSummary(); }
});
renderSecretSummary();
render();
</script>
</body>
</html>`;
}

export async function openPiiDashboard(context: vscode.ExtensionContext): Promise<void> {
    if (_panel) {
        _panel.reveal(vscode.ViewColumn.One);
        return;
    }
    _panel = vscode.window.createWebviewPanel(
        "piiaiproxyPiiDashboard",
        "PII Redaction Dashboard",
        vscode.ViewColumn.One,
        { enableScripts: true, retainContextWhenHidden: true }
    );
    _panel.webview.html = getDashboardHtml();
    _panel.webview.onDidReceiveMessage(async (message) => {
        if (message.type === "clear") {
            _events = [];
            await persist();
            refreshStatusBar();
            await _panel?.webview.postMessage({ type: "cleared" });
        } else if (message.type === "openSecretFiles") {
            await openSecretFilesMonitor(context);
        }
    });
    _panel.onDidDispose(() => {
        _panel = undefined;
    });
    context.subscriptions.push(_panel);
}
