import * as vscode from "vscode";
import { logger } from "./logger";

/** Setting listing the files whose values must never leave the machine. */
export const SECRET_FILE_SETTING = "piiaiproxy.piiRedactionSecretFiles";

/**
 * Default entries: the usual dotenv files. Entries are used exactly as
 * written, so the initial scan stays cheap; add a `**\/` pattern only when a
 * workspace-wide search is really wanted.
 */
export const DEFAULT_SECRET_FILE_GLOBS: readonly string[] = [".env", ".env.*"];

const MAX_FILES = 20;
const MAX_VALUES = 500;
const MIN_VALUE_LENGTH = 6;
const MAX_VALUE_LENGTH = 512;
const REFRESH_INTERVAL_MS = 60_000;

/**
 * Common configuration values that are not secrets. Redacting them everywhere
 * would mangle ordinary prompts for no benefit.
 */
const IGNORED_VALUES = new Set([
    "true", "false", "null", "undefined", "yes", "no", "on", "off",
    "development", "production", "staging", "local", "localhost", "dev", "prod",
    "test", "testing", "example", "default", "admin", "root",
    "debug", "info", "warn", "warning", "error", "verbose", "trace",
    "utf-8", "utf8", "en", "us", "eu",
]);

let _values: readonly string[] = [];
let _statuses: readonly SecretFileStatus[] = [];
let _searches: readonly SecretFileSearchEntry[] = [];
let _lastRefresh = 0;
let _refreshInFlight: Promise<void> | undefined;
const _changeListeners = new Set<() => void>();

/** Subscribe to successful reloads (used by the monitor panel). */
export function onSecretFilesChanged(listener: () => void): { dispose(): void } {
    _changeListeners.add(listener);
    return { dispose: () => _changeListeners.delete(listener) };
}

function notifyChanged(): void {
    for (const listener of _changeListeners) {
        listener();
    }
}

/** Current snapshot of secret values drawn from the configured files. */
export function getKnownSecretValues(): readonly string[] {
    return _values;
}

/** Per-file load status for the monitor panel. */
export function getSecretFileStatuses(): readonly SecretFileStatus[] {
    return _statuses;
}

/** How each configured entry was interpreted and how many files it matched. */
export function getSecretFileSearches(): readonly SecretFileSearchEntry[] {
    return _searches;
}

/** Workspace folders the configured entries are resolved against. */
export function getSecretFileRoots(): string[] {
    return (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
}

/** Epoch milliseconds of the last successful refresh (0 when never loaded). */
export function getSecretFilesLastRefresh(): number {
    return _lastRefresh;
}

function normaliseValue(rawValue: string): string | undefined {
    let value = rawValue.trim();
    if (!value) {
        return undefined;
    }
    // Strip an unquoted trailing comment: KEY=value # note
    if (!/^["'`]/.test(value)) {
        const comment = value.search(/\s#/);
        if (comment >= 0) {
            value = value.slice(0, comment).trim();
        }
    }
    if (
        (value.startsWith("\"") && value.endsWith("\"")) ||
        (value.startsWith("'") && value.endsWith("'"))
    ) {
        value = value.slice(1, -1).trim();
    }
    if (!value || value.startsWith("$") || /^<.*>$/.test(value)) {
        return undefined;
    }
    if (value.length < MIN_VALUE_LENGTH || value.length > MAX_VALUE_LENGTH) {
        return undefined;
    }
    if (IGNORED_VALUES.has(value.toLowerCase()) || /^\d+$/.test(value)) {
        return undefined;
    }
    return value;
}

/** Passwords embedded in URL userinfo, e.g. `postgres://user:pass@host/db`. */
function embeddedUrlPasswords(value: string): string[] {
    const match = /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:([^/\s@]+)@/i.exec(value);
    if (!match) {
        return [];
    }
    const password = normaliseValue(decodeURIComponent(match[1]));
    return password ? [password] : [];
}

function addCandidate(into: Set<string>, rawValue: string): void {
    const value = normaliseValue(rawValue);
    if (!value) {
        return;
    }
    into.add(value);
    for (const password of embeddedUrlPasswords(value)) {
        into.add(password);
    }
}

function collectJsonValues(node: unknown, into: Set<string>): void {
    if (typeof node === "string") {
        addCandidate(into, node);
        return;
    }
    if (Array.isArray(node)) {
        for (const item of node) {
            collectJsonValues(item, into);
        }
        return;
    }
    if (node && typeof node === "object") {
        for (const child of Object.values(node as Record<string, unknown>)) {
            collectJsonValues(child, into);
        }
    }
}

/** PHP/JS-style assignments worth parsing from configured secret files. */
const PHP_VALUE_PATTERNS: readonly RegExp[] = [
    /^\s*(?:(?:public|private|protected|static|readonly|var)\s+)*\$[A-Za-z_]\w*\s*=\s*(.+?)\s*;\s*(?:\/\/.*)?$/,
    /^\s*define\s*\(\s*['"][^'"]+['"]\s*,\s*(.+?)\s*\)\s*;\s*(?:\/\/.*)?$/,
    /^\s*const\s+[A-Za-z_]\w*\s*=\s*(.+?)\s*;\s*(?:\/\/.*)?$/,
    /^\s*['"][^'"]+['"]\s*=>\s*(.+?)\s*,?\s*(?:\/\/.*)?$/,
];

function looksLikePhpAssignment(line: string): boolean {
    return /^(?:(?:public|private|protected|static|readonly|var)\s+)*\$/.test(line)
        || /^define\s*\(/.test(line)
        || /^const\s+[A-Za-z_]/.test(line)
        || /^['"][^'"]+['"]\s*=>/.test(line);
}

/** Extract the quoted literal from a PHP assignment line, if any. */
function phpStringLiteral(line: string): string | undefined {
    for (const pattern of PHP_VALUE_PATTERNS) {
        const match = pattern.exec(line);
        if (!match) {
            continue;
        }
        const quoted = /^(['"])(.*)\1$/s.exec(match[1].trim());
        return quoted ? quoted[2] : undefined;
    }
    return undefined;
}

/**
 * Extract candidate secret values from a file's text.
 *
 * `.json` files contribute their leaf strings; PHP-style assignments
 * (`$name = '…'`, `define('NAME', '…')`, `const NAME = '…'`, `'key' => '…'`)
 * contribute their string literals; everything else is parsed as
 * `KEY=value` / `key: value` lines, which covers `.env`, `.npmrc` and simple
 * config formats. Common non-secret values and short strings are dropped.
 */
export function parseSecretValues(content: string, fileName = ""): string[] {
    const values = new Set<string>();
    if (/\.json$/i.test(fileName)) {
        try {
            collectJsonValues(JSON.parse(content), values);
            return [...values];
        } catch {
            // Fall through to line parsing for malformed JSON.
        }
    }
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#") || line.startsWith(";") || line.startsWith("//")) {
            continue;
        }
        if (looksLikePhpAssignment(line)) {
            const literal = phpStringLiteral(line);
            if (literal) {
                addCandidate(values, literal);
            }
            // Never fall through: a non-literal right-hand side (a call, an
            // array, a variable) must not be captured as a value.
            continue;
        }
        const match = /^(?:export\s+)?["']?([^=:\s#;]+)["']?\s*[=:]\s*(.*)$/.exec(line);
        if (!match) {
            continue;
        }
        addCandidate(values, match[2]);
    }
    return [...values];
}

/** Glob patterns currently configured for secret files. */
export function getConfiguredSecretFileGlobs(): string[] {
    return configuredGlobs();
}

/** A configured entry, interpreted either as a glob or as an explicit path. */
export interface SecretFileEntry {
    /** Entry exactly as configured. */
    raw: string;
    kind: "glob" | "path";
    /** Glob with any `**\/` prefix applied, or the path to resolve. */
    resolved: string;
}

/** One configured entry and how many files it matched on the last refresh. */
export interface SecretFileSearchEntry {
    entry: string;
    resolved: string;
    matches: number;
}

const GLOB_META = /[*?[\]{}]/;

function isAbsolutePath(entry: string): boolean {
    return entry.startsWith("file:")
        || /^[a-zA-Z]:[\\/]/.test(entry)
        || entry.startsWith("\\\\")
        || entry.startsWith("/");
}

/**
 * Interpret one configured entry.
 *
 * - contains glob characters (`*`, `?`, `[…]`, `{…}`) → glob, used as written
 * - contains a path separator (or is absolute) → explicit file path
 * - anything else (`.env`, `secrets.php`) → glob name, used as written
 *
 * Patterns are not widened to `**\/` so startup and periodic scans stay cheap;
 * direct paths cost only a single `stat` and are the way to reach a nested file.
 */
export function parseSecretFileEntry(entry: string): SecretFileEntry {
    const raw = entry.trim();
    if (!hasGlobMeta(raw) && (isAbsolutePath(raw) || /[\\/]/.test(raw))) {
        return { raw, kind: "path", resolved: raw };
    }
    return { raw, kind: "glob", resolved: raw };
}

function hasGlobMeta(entry: string): boolean {
    return GLOB_META.test(entry);
}

function configuredGlobs(): string[] {
    const config = vscode.workspace.getConfiguration();
    const globs = config.get<string[]>(SECRET_FILE_SETTING, [...DEFAULT_SECRET_FILE_GLOBS]);
    return (globs ?? []).map((glob) => glob.trim()).filter(Boolean);
}

/** Add entries to the setting (workspace scope when a folder is open). */
export async function addSecretFileEntries(entries: readonly string[]): Promise<string[]> {
    const cleaned = entries.map((entry) => entry.trim()).filter(Boolean);
    const config = vscode.workspace.getConfiguration();
    const current = configuredGlobs();
    const next = [...new Set([...current, ...cleaned])];
    const target = vscode.workspace.workspaceFolders?.length
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
    await config.update(SECRET_FILE_SETTING, next, target);
    await refreshKnownSecretValues(true);
    return next;
}

/** Add glob patterns to the setting. */
export async function addSecretFileGlobs(globs: readonly string[]): Promise<string[]> {
    return addSecretFileEntries(globs);
}

/**
 * Add explicitly picked files to the setting.
 *
 * Files inside a workspace folder are stored workspace-relative with `/`
 * separators so the setting stays portable; files elsewhere are stored as
 * absolute paths.
 */
export async function addSecretFilePaths(paths: readonly string[]): Promise<string[]> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const relative = paths.map((filePath) => {
        const unified = filePath.replace(/\\/g, "/");
        try {
            const uri = vscode.Uri.file(filePath);
            const folder = folders.find((candidate) => {
                const root = candidate.uri.path.replace(/\/+$/, "");
                return uri.path === root || uri.path.startsWith(`${root}/`);
            });
            if (!folder) {
                return unified;
            }
            const root = folder.uri.path.replace(/\/+$/, "");
            return uri.path.slice(root.length + 1);
        } catch {
            return unified;
        }
    });
    return addSecretFileEntries(relative.filter(Boolean));
}

/** Per-file load result shown by the monitor panel (never the values). */
export interface SecretFileStatus {
    /** Workspace-relative path, safe to display. */
    path: string;
    valueCount: number;
    error?: string;
}

/** Expand one entry into candidate files without reading them yet. */
async function findFilesForEntry(entry: SecretFileEntry): Promise<vscode.Uri[]> {
    if (entry.kind === "glob") {
        return vscode.workspace.findFiles(entry.resolved, "**/node_modules/**", MAX_FILES);
    }

    const candidates: vscode.Uri[] = [];
    if (entry.resolved.startsWith("file:")) {
        candidates.push(vscode.Uri.parse(entry.resolved));
    } else if (isAbsolutePath(entry.resolved)) {
        candidates.push(vscode.Uri.file(entry.resolved));
    } else {
        for (const folder of vscode.workspace.workspaceFolders ?? []) {
            const segments = entry.resolved.split(/[\\/]+/).filter(Boolean);
            if (segments.length) {
                candidates.push(vscode.Uri.joinPath(folder.uri, ...segments));
            }
        }
    }

    const existing: vscode.Uri[] = [];
    for (const candidate of candidates) {
        try {
            await vscode.workspace.fs.stat(candidate);
            existing.push(candidate);
        } catch {
            // A configured path that does not exist is reported in the monitor
            // as "not found" instead of failing the whole refresh.
        }
    }
    return existing;
}

async function readValuesFromFiles(
    entries: string[]
): Promise<{ values: string[]; statuses: SecretFileStatus[]; searches: SecretFileSearchEntry[] }> {
    const values = new Set<string>();
    const statuses: SecretFileStatus[] = [];
    const searches: SecretFileSearchEntry[] = [];
    const seen = new Set<string>();
    let fileCount = 0;
    for (const rawEntry of entries) {
        if (fileCount >= MAX_FILES || values.size >= MAX_VALUES) {
            break;
        }
        const entry = parseSecretFileEntry(rawEntry);
        const matched = await findFilesForEntry(entry);
        let matchedCount = 0;
        for (const uri of matched) {
            if (fileCount >= MAX_FILES) {
                break;
            }
            if (seen.has(uri.toString())) {
                matchedCount++;
                continue;
            }
            seen.add(uri.toString());
            fileCount++;
            matchedCount++;
            const displayPath = vscode.workspace.asRelativePath(uri, false);
            try {
                const bytes = await vscode.workspace.fs.readFile(uri);
                const text = new TextDecoder("utf-8").decode(bytes);
                const parsed = parseSecretValues(text, uri.path);
                for (const value of parsed) {
                    if (values.size >= MAX_VALUES) {
                        break;
                    }
                    values.add(value);
                }
                statuses.push({ path: displayPath, valueCount: parsed.length });
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                statuses.push({ path: displayPath, valueCount: 0, error: message });
                logger.debug("request.piiScan", {
                    secretFileRead: "failed",
                    file: uri.fsPath,
                    error: message,
                });
            }
        }
        if (entry.kind === "path" && matchedCount === 0) {
            statuses.push({ path: entry.raw, valueCount: 0, error: "not found" });
        }
        searches.push({ entry: entry.raw, resolved: entry.resolved, matches: matchedCount });
    }
    return { values: [...values], statuses, searches };
}

/** Reload the known values from the configured files. */
export async function refreshKnownSecretValues(force = false): Promise<void> {
    if (_refreshInFlight) {
        await _refreshInFlight;
        if (!force) {
            return;
        }
    } else if (!force && Date.now() - _lastRefresh < REFRESH_INTERVAL_MS) {
        return;
    }
    _refreshInFlight = (async () => {
        try {
            const entries = configuredGlobs();
            if (entries.length === 0) {
                _values = [];
                _statuses = [];
                _searches = [];
            } else {
                const loaded = await readValuesFromFiles(entries);
                _values = loaded.values;
                _statuses = loaded.statuses;
                _searches = loaded.searches;
            }
            _lastRefresh = Date.now();
            // Never log the values themselves, only where we looked and how many were found.
            logger.debug("request.piiScan", {
                secretFileEntries: _searches.map((search) => `${search.entry} → ${search.resolved} (${search.matches})`),
                secretFiles: _statuses.length,
                secretFileValues: _values.length,
            });
            notifyChanged();
        } catch (error) {
            logger.warn("request.piiScan", {
                secretFileValues: "refreshFailed",
                error: error instanceof Error ? error.message : String(error),
            });
        } finally {
            _refreshInFlight = undefined;
        }
    })();
    return _refreshInFlight;
}

/** Fire-and-forget refresh used from the synchronous sanitisation path. */
export function maybeRefreshKnownSecretValues(): void {
    if (Date.now() - _lastRefresh >= REFRESH_INTERVAL_MS) {
        void refreshKnownSecretValues();
    }
}

/**
 * Start watching for changes to the configured secret files and load them.
 *
 * @param context The extension context (listeners are registered for disposal).
 */
export function initSecretFileWatching(context: vscode.ExtensionContext): void {
    void refreshKnownSecretValues(true);
    context.subscriptions.push(
        vscode.workspace.onDidSaveTextDocument(() => {
            void refreshKnownSecretValues(true);
        }),
        vscode.workspace.onDidChangeWorkspaceFolders(() => {
            void refreshKnownSecretValues(true);
        }),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration(SECRET_FILE_SETTING)) {
                void refreshKnownSecretValues(true);
            }
        })
    );
}
