import * as vscode from "vscode";
import type { PiiFinding } from "./piiSanitizer";

export interface PiiRedactionEvent {
    timestamp: string;
    modelId: string;
    apiMode: string;
    redactionCount: number;
    findings: PiiFinding[];
}

const STATE_KEY = "piiaiproxy.piiRedactionEvents";
const MAX_EVENTS = 500;

let _state: vscode.Memento | undefined;
let _events: PiiRedactionEvent[] = [];
let _statusBarItem: vscode.StatusBarItem | undefined;
let _panel: vscode.WebviewPanel | undefined;

function refreshStatusBar(): void {
    if (!_statusBarItem) return;
    const total = _events.reduce((sum, event) => sum + event.redactionCount, 0);
    _statusBarItem.text = total > 0
        ? `$(shield) PII ${total}`
        : "$(shield) PII 0";
    _statusBarItem.tooltip = `${total} redaction(s) across ${_events.length} request(s)`;
}

async function persist(): Promise<void> {
    await _state?.update(STATE_KEY, _events);
}

export function initPiiDashboard(context: vscode.ExtensionContext): vscode.StatusBarItem {
    _state = context.globalState;
    const persisted = context.globalState.get<PiiRedactionEvent[]>(STATE_KEY, []);
    _events = persisted.slice(-MAX_EVENTS);

    _statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
    _statusBarItem.name = "PII Redaction";
    _statusBarItem.command = "piiaiproxy.openPiiDashboard";
    context.subscriptions.push(_statusBarItem);
    refreshStatusBar();
    _statusBarItem.show();
    return _statusBarItem;
}

export function recordPiiRedactions(
    modelId: string,
    apiMode: string,
    findings: PiiFinding[],
    redactionCount: number
): void {
    if (redactionCount <= 0 || findings.length === 0) return;
    _events.push({
        timestamp: new Date().toISOString(),
        modelId,
        apiMode,
        redactionCount,
        findings,
    });
    if (_events.length > MAX_EVENTS) {
        _events = _events.slice(-MAX_EVENTS);
    }
    refreshStatusBar();
    void persist();
    if (_panel) {
        void _panel.webview.postMessage({ type: "update", events: _events });
    }
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function getDashboardHtml(webview: vscode.Webview): string {
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    const eventsJson = JSON.stringify(_events).replace(/</g, "\\u003c");
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
body { font-family: var(--vscode-font-family); color: var(--vscode-editor-foreground); background: var(--vscode-editor-background); padding: 16px; }
h1 { font-size: 20px; margin-bottom: 4px; } h2 { font-size: 14px; margin-top: 20px; }
.summary { display:flex; gap:12px; margin:16px 0; }
.card { border:1px solid var(--vscode-panel-border); border-radius:6px; padding:12px; min-width:150px; }
.card strong { display:block; font-size:24px; }
table { border-collapse:collapse; width:100%; } th,td { text-align:left; border-bottom:1px solid var(--vscode-panel-border); padding:8px; }
.path { font-family:var(--vscode-editor-font-family); color:var(--vscode-textLink-foreground); }
.empty { color:var(--vscode-descriptionForeground); }
button { background:var(--vscode-button-background); color:var(--vscode-button-foreground); border:0; padding:6px 10px; cursor:pointer; }
</style>
</head>
<body>
<h1>PII Redaction Dashboard</h1>
<div class="summary">
  <div class="card"><strong id="requestCount">0</strong>affected requests</div>
  <div class="card"><strong id="redactionCount">0</strong>redactions</div>
  <div class="card"><strong id="categoryCount">0</strong>categories</div>
</div>
<button id="clear">Clear history</button>
<h2>Recent redactions</h2>
<div id="table"></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
let events = ${eventsJson};
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function render() {
  const requestCount = events.length;
  const redactionCount = events.reduce((sum,e) => sum + e.redactionCount, 0);
  const categories = new Set(events.flatMap(e => e.findings.map(f => f.category)));
  document.querySelector("#requestCount").textContent = requestCount;
  document.querySelector("#redactionCount").textContent = redactionCount;
  document.querySelector("#categoryCount").textContent = categories.size;
  if (!events.length) {
    document.querySelector("#table").innerHTML = '<p class="empty">No PII or secrets have been found.</p>';
    return;
  }
  const rows = [];
  for (const event of events.slice().reverse()) {
    for (const finding of event.findings) {
      rows.push('<tr><td>' + escapeHtml(new Date(event.timestamp).toLocaleString()) + '</td><td>' + escapeHtml(event.apiMode) + '</td><td>' + escapeHtml(event.modelId) + '</td><td>' + escapeHtml(finding.category) + '</td><td class="path">' + escapeHtml(finding.path || '(text content)') + '</td><td>' + finding.count + '</td></tr>');
    }
  }
  document.querySelector("#table").innerHTML = '<table><thead><tr><th>Time</th><th>API</th><th>Model</th><th>Category</th><th>Request path</th><th>Count</th></tr></thead><tbody>' + rows.join("") + '</tbody></table>';
}
document.querySelector("#clear").addEventListener("click", () => vscode.postMessage({type:"clear"}));
window.addEventListener("message", event => {
  if (event.data.type === "update") { events = event.data.events; render(); }
  if (event.data.type === "cleared") { events = []; render(); }
});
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
    _panel.webview.html = getDashboardHtml(_panel.webview);
    _panel.webview.onDidReceiveMessage(async (message) => {
        if (message.type === "clear") {
            _events = [];
            await persist();
            refreshStatusBar();
            await _panel?.webview.postMessage({ type: "cleared" });
        }
    });
    _panel.onDidDispose(() => {
        _panel = undefined;
    });
    context.subscriptions.push(_panel);
}
