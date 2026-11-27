import * as vscode from "vscode";
import {
    SECRET_FILE_SETTING,
    addSecretFileGlobs,
    addSecretFilePaths,
    getConfiguredSecretFileGlobs,
    getKnownSecretValues,
    getSecretFileRoots,
    getSecretFileSearches,
    getSecretFileStatuses,
    getSecretFilesLastRefresh,
    onSecretFilesChanged,
    refreshKnownSecretValues,
} from "./secretFiles";

let _panel: vscode.WebviewPanel | undefined;
let _changeSubscription: { dispose(): void } | undefined;

/** Snapshot sent to the webview; never includes the values themselves. */
function currentState(): {
    files: { path: string; valueCount: number; error?: string }[];
    globs: string[];
    searches: { entry: string; resolved: string; matches: number }[];
    roots: string[];
    valueCount: number;
    lastRefresh: string | null;
} {
    const lastRefresh = getSecretFilesLastRefresh();
    return {
        files: getSecretFileStatuses().map((status) => ({
            path: status.path,
            valueCount: status.valueCount,
            ...(status.error ? { error: status.error } : {}),
        })),
        globs: getConfiguredSecretFileGlobs(),
        searches: getSecretFileSearches().map((search) => ({
            entry: search.entry,
            resolved: search.resolved,
            matches: search.matches,
        })),
        roots: getSecretFileRoots(),
        valueCount: getKnownSecretValues().length,
        lastRefresh: lastRefresh ? new Date(lastRefresh).toISOString() : null,
    };
}

async function pushState(): Promise<void> {
    if (_panel) {
        await _panel.webview.postMessage({ type: "update", state: currentState() });
    }
}

function getMonitorHtml(): string {
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    const stateJson = JSON.stringify(currentState()).replace(/</g, "\\u003c");
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
body { font-family: var(--vscode-font-family); color: var(--vscode-editor-foreground); background: var(--vscode-editor-background); padding: 16px; }
h1 { font-size: 20px; margin-bottom: 4px; }
.summary { display:flex; gap:12px; margin:16px 0; }
.card { border:1px solid var(--vscode-panel-border); border-radius:6px; padding:12px; min-width:150px; }
.card strong { display:block; font-size:24px; }
table { border-collapse:collapse; width:100%; margin-top:8px; }
th,td { text-align:left; border-bottom:1px solid var(--vscode-panel-border); padding:8px; vertical-align:top; }
th { color: var(--vscode-descriptionForeground); font-weight:600; font-size:12px; }
.hint { color:var(--vscode-descriptionForeground); font-size:12px; }
.error { color: var(--vscode-errorForeground); }
.actions { display:flex; gap:8px; margin:12px 0; }
button { background:var(--vscode-button-background); color:var(--vscode-button-foreground); border:0; padding:6px 10px; cursor:pointer; }
button.secondary { background:var(--vscode-button-secondaryBackground); color:var(--vscode-button-secondaryForeground); }
ul.globs { margin:4px 0 0; padding-left:18px; font-family:var(--vscode-editor-font-family); font-size:12px; }
</style>
</head>
<body>
<h1>Secret File Monitor</h1>
<p class="hint">Values loaded from these files are redacted wherever they appear in outbound requests. Only file names, item counts and timestamps are shown here — the values themselves never leave the sanitizer.</p>
<div class="summary">
  <div class="card"><strong id="fileCount">0</strong>monitored files</div>
  <div class="card"><strong id="valueCount">0</strong>monitored values</div>
  <div class="card"><strong id="lastRefresh">never</strong>last refresh</div>
</div>
<div class="actions">
  <button id="add">Add files…</button>
  <button id="addPattern" class="secondary">Add pattern…</button>
  <button id="refresh" class="secondary">Refresh now</button>
  <button id="settings" class="secondary">Open settings</button>
</div>
<h2>Where we look</h2>
<p class="hint" id="roots"></p>
<ul class="globs" id="globs"></ul>
<p class="hint">An entry is used as written: a name or glob such as <code>.env</code>, <code>.env.*</code> or <code>config/*.json</code> goes to VS Code's file search, while a path such as <code>config/secrets.php</code> or <code>C:\\app\\.env</code> is read directly. <code>node_modules</code> is always skipped.</p>
<h2>Files</h2>
<div id="files"></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
let state = ${stateJson};
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function render() {
  document.querySelector("#fileCount").textContent = state.files.length;
  document.querySelector("#valueCount").textContent = state.valueCount;
  document.querySelector("#lastRefresh").textContent = state.lastRefresh ? new Date(state.lastRefresh).toLocaleTimeString() : "never";
  const roots = document.querySelector("#roots");
  roots.textContent = state.roots.length
    ? "Workspace folders: " + state.roots.join(", ")
    : "No workspace folder is open, so relative entries cannot be resolved.";
  const searches = state.searches.length
    ? state.searches
    : state.globs.map(entry => ({ entry, resolved: entry, matches: 0 }));
  document.querySelector("#globs").innerHTML = searches.length
    ? searches.map(search =>
        '<li>' + escapeHtml(search.entry) +
        ' <span class="hint">→ ' + escapeHtml(search.resolved) +
        ' · ' + search.matches + ' file' + (search.matches === 1 ? '' : 's') + '</span></li>'
      ).join("")
    : '<li class="hint">none — set the setting to [] to disable, or add a file above</li>';
  if (!state.files.length) {
    document.querySelector("#files").innerHTML = '<p class="hint">No files matched. Use “Add files…” to pick a file directly, or “Add pattern…” for something like <code>.env</code>.</p>';
    return;
  }
  const rows = state.files.map(file =>
    '<tr><td>' + escapeHtml(file.path) + '</td><td>' + file.valueCount + '</td><td>' +
    (file.error ? '<span class="error">' + escapeHtml(file.error) + '</span>' : '<span class="hint">loaded</span>') +
    '</td></tr>'
  ).join("");
  document.querySelector("#files").innerHTML = '<table><thead><tr><th>File</th><th>Values</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table>';
}
document.querySelector("#add").addEventListener("click", () => vscode.postMessage({ type: "addFiles" }));
document.querySelector("#addPattern").addEventListener("click", () => vscode.postMessage({ type: "addPattern" }));
document.querySelector("#refresh").addEventListener("click", () => vscode.postMessage({ type: "refresh" }));
document.querySelector("#settings").addEventListener("click", () => vscode.postMessage({ type: "settings" }));
window.addEventListener("message", event => {
  if (event.data.type === "update") { state = event.data.state; render(); }
});
render();
</script>
</body>
</html>`;
}

/** Open (or focus) the secret file monitor panel. */
export async function openSecretFilesMonitor(context: vscode.ExtensionContext): Promise<void> {
    if (_panel) {
        _panel.reveal(vscode.ViewColumn.One);
        await pushState();
        return;
    }
    _panel = vscode.window.createWebviewPanel(
        "piiaiproxySecretFiles",
        "Secret File Monitor",
        vscode.ViewColumn.One,
        { enableScripts: true, retainContextWhenHidden: true }
    );
    // Load before rendering so the first paint already lists the files.
    await refreshKnownSecretValues(true);
    _panel.webview.html = getMonitorHtml();
    _changeSubscription = onSecretFilesChanged(() => {
        void pushState();
    });
    context.subscriptions.push(_changeSubscription);
    _panel.webview.onDidReceiveMessage(async (message) => {
        if (message.type === "refresh") {
            await refreshKnownSecretValues(true);
            await pushState();
        } else if (message.type === "addFiles") {
            const picked = await vscode.window.showOpenDialog({
                title: "Add secret files to monitor",
                openLabel: "Monitor",
                canSelectMany: true,
                canSelectFolders: false,
                canSelectFiles: true,
            });
            if (picked?.length) {
                await addSecretFilePaths(picked.map((uri) => uri.fsPath));
                await pushState();
            }
        } else if (message.type === "addPattern") {
            const input = await vscode.window.showInputBox({
                title: "Add secret file pattern",
                prompt: "Glob matched from each workspace folder, for example **/*.env, config/*.json or **/secrets.php",
                placeHolder: "**/*.env",
                ignoreFocusOut: true,
            });
            if (input?.trim()) {
                const globs = input.split(",").map((glob) => glob.trim()).filter(Boolean);
                await addSecretFileGlobs(globs);
                await pushState();
            }
        } else if (message.type === "settings") {
            await vscode.commands.executeCommand("workbench.action.openSettings", SECRET_FILE_SETTING);
        }
    });
    _panel.onDidDispose(() => {
        _panel = undefined;
        _changeSubscription?.dispose();
        _changeSubscription = undefined;
    });
    context.subscriptions.push(_panel);
    await pushState();
}
