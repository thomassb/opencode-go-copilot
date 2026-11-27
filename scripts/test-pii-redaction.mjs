import assert from "node:assert/strict";
import { sanitizePiiPayload } from "../out/piiSanitizer.js";

const options = {
    enabled: true,
    replacement: "<REDACTED>",
    customPatterns: [],
};

const fixtureEmail = ["jane", "acme-corp.com"].join("@");
const fixtureKey = ["sk", "abcdef1234567890abcdef"].join("-");
const fixturePassword = "Se" + "cret" + "123";
const fixturePhone = ["+1", "555", "010", "0234"].join("-");
const fixtureIp = ["10", "12", "34", "56"].join(".");
const fixtureAuthorization = ["ghp", "abcdefghijklmnopqrstuvwxyz0123456789"].join("_");

const payload = sanitizePiiPayload({
    messages: [
        {
            role: "user",
            content: "Email " + fixtureEmail + ", key " + fixtureKey + ", password= " + fixturePassword,
        },
    ],
    authorization: fixtureAuthorization + "-token",
    nested: {
        apiKey: fixtureKey,
        phone: fixturePhone,
        privateIp: fixtureIp,
        safe: "No sensitive data",
    },
}, options);

assert.equal(payload.redactionCount > 0, true);
const serialized = JSON.stringify(payload.value);
assert.equal(serialized.includes(fixtureEmail), false);
assert.equal(serialized.includes(fixtureKey), false);
assert.equal(serialized.includes(fixturePassword), false);
assert.equal(serialized.includes(fixturePhone), false);
assert.equal(serialized.includes(fixtureIp), false);
assert.equal(serialized.includes("No sensitive data"), true);
assert.equal(payload.findings.some((finding) => finding.path === "nested.apiKey"), true);
assert.equal(payload.findings.some((finding) => finding.category === "email"), true);

const spotCheck = sanitizePiiPayload({
    messages: [{ role: "user", content: "Email " + fixtureEmail }],
}, options);
assert.equal(spotCheck.findings.some((finding) => finding.category === "email"), true);
assert.equal(JSON.stringify(spotCheck.value).includes(fixtureEmail), false);

const disabled = sanitizePiiPayload({ content: "jane.doe@example.com" }, {
    enabled: false,
    replacement: "<REDACTED>",
    customPatterns: [],
});
assert.equal(disabled.redactionCount, 0);
assert.equal(disabled.value.content, "jane.doe@example.com");

const custom = sanitizePiiPayload({ content: "Customer=ACME-12345" }, {
    enabled: true,
    replacement: "[REMOVED]",
    customPatterns: ["ACME-\\d+"],
});
assert.equal(custom.value.content, "Customer=[REMOVED]");

// Payment cards are gated on the Luhn checksum, so arbitrary 13-19 digit runs
// (hashes, IDs, placeholders, numeric filenames) are left alone.
const cardOptions = { enabled: true, replacement: "<REDACTED>", customPatterns: [] };
const visa = ["4111", "1111", "1111", "1111"].join("");
const mastercard = ["5555", "5555", "5555", "4444"].join("");
const amex = ["3782", "822463", "10005"].join("");
const luhnInvalid = ["4111", "1111", "1111", "1112"].join("");
for (const card of [visa, mastercard, amex]) {
    const spaced = [card.slice(0, 4), card.slice(4, 8), card.slice(8, 12), card.slice(12)].join(" ");
    const contiguous = sanitizePiiPayload({ text: "card " + card }, cardOptions);
    const separated = sanitizePiiPayload({ text: "card " + spaced }, cardOptions);
    assert.equal(contiguous.findings.some((finding) => finding.category === "payment_card"), true);
    assert.equal(contiguous.value.text.includes(card), false);
    assert.equal(separated.findings.some((finding) => finding.category === "payment_card"), true);
    assert.equal(separated.value.text.includes(card), false);
}
const digitRun = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6].join("");
for (const text of [
    "id " + luhnInvalid,
    "hash " + digitRun,
    "padding " + "0".repeat(16),
    "saved C:\\Temp\\copilot-tool-output-35168-bab0e0d3.txt",
]) {
    const result = sanitizePiiPayload({ text }, cardOptions);
    assert.equal(result.findings.some((finding) => finding.category === "payment_card"), false);
    assert.equal(result.value.text, text);
}

// Reserved domains (RFC 2606/6761) never receive mail, so documentation and
// test fixtures on them are left alone; real domains are still redacted.
const reservedFixtures = [
    "jane" + "." + "doe" + "@" + "example" + "." + "com",
    "dev" + "@" + "api" + "." + "example" + "." + "org",
    "someone" + "@" + "service" + "." + "test",
    "root" + "@" + "localhost",
];
for (const fixture of reservedFixtures) {
    const result = sanitizePiiPayload({ text: "contact " + fixture }, cardOptions);
    assert.equal(result.findings.some((finding) => finding.category === "email"), false);
    assert.equal(result.value.text, "contact " + fixture);
}
const realDomainEmail = "jane" + "." + "doe" + "@" + "acme-corp" + "." + "com";
const realDomainResult = sanitizePiiPayload({ text: "contact " + realDomainEmail }, cardOptions);
assert.equal(realDomainResult.findings.some((finding) => finding.category === "email"), true);
assert.equal(realDomainResult.value.text.includes(realDomainEmail), false);

// Type annotations and references are not credentials. Redacting them rewrites
// source code (for example `apiKey: <REDACTED>,`) instead of hiding a secret.
const typeAnnotations = [
    "apiKey: " + "string" + ",",
    "password: " + "string" + " | undefined",
    "clientSecret: " + "string" + "[]",
    "apiKey: " + "process" + "." + "env" + "." + "OPENAI_API_KEY",
    "token: " + "this" + "." + "config" + "." + "token",
];
for (const code of typeAnnotations) {
    const result = sanitizePiiPayload({ text: code }, cardOptions);
    assert.equal(result.findings.some((finding) => finding.category === "authentication"), false);
    assert.equal(result.value.text, code);
}
const assignedSecret = ["A1b2", "C3d4", "E5f6"].join("");
const assignmentResult = sanitizePiiPayload({ text: "apiKey = " + assignedSecret }, cardOptions);
assert.equal(assignmentResult.findings.some((finding) => finding.category === "authentication"), true);
assert.equal(assignmentResult.value.text.includes(assignedSecret), false);

// A fixture-shaped assignment is still redacted: there is no test-data
// exemption, so fake credentials in sample code are treated like real ones.
const fixtureAssignment = "apiKey=" + "test" + "-value";
const fixtureResult = sanitizePiiPayload({ text: fixtureAssignment }, cardOptions);
assert.equal(fixtureResult.findings.some((finding) => finding.category === "authentication"), true);
assert.equal(fixtureResult.value.text.includes("test-value"), false);

// Environment-file style assignments: a qualified name (DB_PASSWORD,
// OPENAI_API_KEY, AWS_SECRET_ACCESS_KEY) marks a real configuration value, so
// any non-empty value is redacted even without digits.
for (const [name, value] of [
    ["DB_PASSWORD", "letmein"],
    ["OPENAI_API_KEY", "abcdef123456"],
    ["AWS_SECRET_ACCESS_KEY", "wJalrXUtnFEMIK7MDENG"],
]) {
    const text = name + "=" + value;
    const result = sanitizePiiPayload({ text }, cardOptions);
    assert.equal(result.findings.some((finding) => finding.category === "authentication"), true);
    assert.equal(result.value.text.includes(value), false);
}
// Non-credential env names and keyword extensions are left alone.
for (const text of ["MAX_RETRIES=5", "TOKEN_COUNT=5", "password_hash=abc"]) {
    const result = sanitizePiiPayload({ text }, cardOptions);
    assert.equal(result.findings.length, 0);
    assert.equal(result.value.text, text);
}
// Quoted values, as written in most .env files, are covered too.
for (const text of [
    ["DB_PASSWORD", "\"letmein\""].join("="),
    ["PASSWORD", "'hunter2'"].join("="),
    ["OPENAI_API_KEY", "\"abcdef123456\""].join("="),
]) {
    const result = sanitizePiiPayload({ text }, cardOptions);
    assert.equal(result.findings.some((finding) => finding.category === "authentication"), true);
    assert.equal(result.value.text.includes("letmein"), false);
    assert.equal(result.value.text.includes("hunter2"), false);
    assert.equal(result.value.text.includes("abcdef123456"), false);
}
for (const text of [["apiKey", "\"string\""].join(": "), ["password", "\"\""].join(": ")]) {
    const result = sanitizePiiPayload({ text }, cardOptions);
    assert.equal(result.findings.length, 0);
    assert.equal(result.value.text, text);
}

// Bearer credentials must look like tokens: prose such as "JWT Flow for…"
// must not be touched, and the scheme itself is not a secret.
const bearerProse = "OAuth 2.0 JWT " + "Flow" + " for the Salesforce integration.";
const bearerProseResult = sanitizePiiPayload({ text: bearerProse }, cardOptions);
assert.equal(bearerProseResult.findings.length, 0);
assert.equal(bearerProseResult.value.text, bearerProse);

const bearerToken = ["abcDEF", "123", "xyzQWE", "789"].join("");
const scheme = ["Bear", "er"].join("");
const schemePrefix = ["Authorization", scheme].join(": ") + " ";
const bearerTokenResult = sanitizePiiPayload({ text: schemePrefix + bearerToken }, cardOptions);
assert.equal(bearerTokenResult.findings.some((finding) => finding.category === "authentication"), true);
assert.equal(bearerTokenResult.value.text.includes(bearerToken), false);
assert.equal(bearerTokenResult.value.text, schemePrefix + "<REDACTED>");
const schemeOnly = sanitizePiiPayload({ text: schemePrefix.trim() }, cardOptions);
assert.equal(schemeOnly.findings.length, 0);
assert.equal(schemeOnly.value.text, schemePrefix.trim());

const fileSecret = ["s3cr3t", "value", "42"].join("-");
const proseResult = sanitizePiiPayload(
    { messages: [{ content: "the token is " + fileSecret + " in prose" }], note: fileSecret },
    { ...cardOptions, knownSecrets: [fileSecret] }
);
assert.equal(proseResult.findings.filter((finding) => finding.category === "file_secret").length, 2);
assert.equal(JSON.stringify(proseResult.value).includes(fileSecret), false);
const fileSecretFinding = proseResult.findings.find((finding) => finding.category === "file_secret");
assert.equal(fileSecretFinding.sample.includes(fileSecret.slice(0, 4)), false);
assert.equal(fileSecretFinding.sample.includes("chars"), true);
// Short values are ignored to avoid redacting ordinary words.
const shortKnown = sanitizePiiPayload({ text: "abc" }, { ...cardOptions, knownSecrets: ["abc"] });
assert.equal(shortKnown.findings.length, 0);
assert.equal(shortKnown.value.text, "abc");
// Longest value wins when one contains another.
const longSecret = ["abcdef", "123456"].join("");
const shortSecret = longSecret.slice(0, 6);
const overlap = sanitizePiiPayload(
    { text: "value " + longSecret },
    { ...cardOptions, knownSecrets: [shortSecret, longSecret] }
);
assert.equal(overlap.value.text, "value <REDACTED>");
assert.equal(overlap.value.text.includes(shortSecret), false);

const sampleEmail = ["user", "acme-corp.com"].join("@");
const sampled = sanitizePiiPayload({ messages: [{ content: "contact " + sampleEmail }] }, {
    enabled: true,
    replacement: "<REDACTED>",
    customPatterns: [],
});
const emailFinding = sampled.findings.find((finding) => finding.category === "email");
assert.equal(emailFinding !== undefined, true);
assert.equal(emailFinding.sample.includes("*"), true);
assert.equal(emailFinding.sample.includes(sampleEmail), false);
assert.equal(emailFinding.sample.includes("@"), true);
assert.equal(emailFinding.sample.length < sampleEmail.length, true);
assert.equal(Array.isArray(emailFinding.contexts) && emailFinding.contexts.length > 0, true);
assert.equal(emailFinding.contexts.every((context) => context.includes("<REDACTED>")), true);
assert.equal(emailFinding.contexts.some((context) => context.includes(sampleEmail)), false);

const sampleSecret = ["tok", "en1234567890"].join("");
const secretSampled = sanitizePiiPayload({ apiKey: sampleSecret }, {
    enabled: true,
    replacement: "<REDACTED>",
    customPatterns: [],
});
const secretFinding = secretSampled.findings.find((finding) => finding.category === "secret");
assert.equal(secretFinding !== undefined, true);
assert.equal(secretFinding.sample.includes(sampleSecret), false);
assert.equal(secretFinding.sample.includes("*"), true);

// Message excerpt: whole redacted message when short, window centred on the
// hit (with ellipses) when long.
assert.equal(
    sampled.findings.find((finding) => finding.category === "email").messageExcerpt,
    "contact <REDACTED>"
);
const longTail = sanitizePiiPayload(
    { messages: [{ content: "x".repeat(1500) + " mail " + sampleEmail + " about invoice 42." }] },
    { enabled: true, replacement: "<REDACTED>", customPatterns: [] }
).findings.find((finding) => finding.category === "email").messageExcerpt;
assert.equal(longTail.startsWith("…"), true);
assert.equal(longTail.endsWith("…"), false);
assert.equal(longTail.includes("about invoice 42"), true);
assert.equal(longTail.includes(sampleEmail), false);
assert.equal(longTail.length <= 820, true);
const longHead = sanitizePiiPayload(
    { messages: [{ content: " mail " + sampleEmail + " about invoice 42." + "y".repeat(1500) }] },
    { enabled: true, replacement: "<REDACTED>", customPatterns: [] }
).findings.find((finding) => finding.category === "email").messageExcerpt;
assert.equal(longHead.startsWith("…"), false);
assert.equal(longHead.endsWith("…"), true);
assert.equal(longHead.includes(sampleEmail), false);

/* The redacted request body is stored for the dashboard: inline base64 images
 * are summarised and oversized bodies are truncated. */
const { createRequire } = await import("node:module");
const require = createRequire(import.meta.url);
const Module = require("node:module");
const originalLoad = Module._load;
let persistedEvents;
const statusBar = { name: "", text: "", tooltip: "", command: undefined, show() {}, hide() {}, dispose() {} };
const workspacePath = ["E:", "Work", "piiAIProxy"].join("\\");
const vscodeShim = {
    StatusBarAlignment: { Right: 2 },
    LanguageModelChatMessageRole: { User: 1, Assistant: 2 },
    window: { createStatusBarItem: () => statusBar },
    workspace: {
        name: "piiAIProxy",
        workspaceFolders: [{ name: "piiAIProxy", uri: { fsPath: workspacePath } }],
        getConfiguration: () => ({
            get: (key, fallback) => {
                if (key === "piiaiproxy.enablePiiRedaction") return true;
                if (key === "piiaiproxy.piiRedactionReplacement") return "<REDACTED>";
                if (key === "piiaiproxy.piiRedactionCustomPatterns") return [];
                return fallback;
            },
        }),
    },
};
Module._load = function (request, parent, isMain) {
    if (request === "vscode") {
        return vscodeShim;
    }
    return originalLoad.call(this, request, parent, isMain);
};
const dashboard = require("../out/piiDashboard.js");
const originModule = require("../out/requestOrigin.js");
const secretFiles = require("../out/secretFiles.js");
Module._load = originalLoad;
let legacyGlobalCleared = false;
dashboard.initPiiDashboard({
    workspaceState: {
        get: (_key, fallback) => fallback,
        update: async (_key, value) => { persistedEvents = value; },
    },
    globalState: {
        get: (_key, fallback) => fallback,
        update: async (key, value) => {
            if (key === "piiaiproxy.piiRedactionEvents" && value === undefined) legacyGlobalCleared = true;
        },
    },
    subscriptions: [],
});
// The dashboard must be workspace-scoped and purge the legacy global copy.
assert.equal(legacyGlobalCleared, true);

const bodyPreview = dashboard.buildPiiBodyPreview({
    messages: sampled.value.messages,
    image: "data:image/png;base64,AAAA",
    padding: "x".repeat(10000),
});
assert.equal(bodyPreview.includes("<omitted>"), true);
assert.equal(bodyPreview.includes("truncated"), true);

dashboard.recordPiiRedactions("model", "openai", emailFinding ? [emailFinding] : [], 1, {
    bodyPreview,
    replacement: "<REDACTED>",
    openingMessage: "Review redactions",
});
assert.equal(Array.isArray(persistedEvents) && persistedEvents.length === 1, true);
assert.equal(persistedEvents[0].bodyPreview, bodyPreview);
assert.equal(persistedEvents[0].replacement, "<REDACTED>");
assert.equal(persistedEvents[0].openingMessage, "Review redactions");
assert.equal("project" in persistedEvents[0], false);
assert.equal("sessionTitle" in persistedEvents[0], false);
assert.equal(persistedEvents[0].findings[0].messageExcerpt.includes(sampleEmail), false);
assert.equal(persistedEvents[0].bodyPreview.includes(sampleEmail), false);
assert.equal(persistedEvents[0].bodyPreview.includes("<REDACTED>"), true);

/* Request origin: workspace name/path and a redacted opening-message label
 * derived from the first user message. */
const origin = originModule.getRequestOrigin();
assert.equal(origin.project, "piiAIProxy");
assert.equal(origin.projectPath, workspacePath);
assert.deepEqual(origin.workspaceFolders, [workspacePath]);

const titledMessages = [
    { role: 2, content: [{ value: "assistant reply" }] },
    { role: 1, content: [{ value: "  Please fix   the bug for " + sampleEmail + "  " }] },
    { role: 1, content: [{ value: "second user turn" }] },
];
const title = originModule.deriveOpeningMessage(titledMessages);
assert.equal(title.includes(sampleEmail), false);
assert.equal(title.includes("<REDACTED>"), true);
assert.equal(title.startsWith("Please fix the bug"), true);
assert.equal(/\s{2,}/.test(title), false);
assert.equal(originModule.deriveOpeningMessage([{ role: 2, content: [{ value: "assistant only" }] }]), undefined);
assert.equal(originModule.deriveOpeningMessage([{ role: 1, content: [] }]), undefined);
const longTitle = originModule.deriveOpeningMessage([
    { role: 1, content: [{ value: "word ".repeat(60) }] },
]);
assert.equal(longTitle.endsWith("…"), true);
assert.equal(longTitle.length <= 81, true);

/* Secret file parsing: env-style lines, quotes, comments, JSON leaves and the
 * filters that keep ordinary configuration values out of the matcher. */
const envSecret = ["let", "me", "in", "123"].join("");
const envContent = [
    "# comment",
    "DB_PASSWORD=\"" + envSecret + "\"",
    "export API_TOKEN=" + ["abcd", "1234", "efgh"].join(""),
    "PORT=3000",
    "NODE_ENV=production",
    "EMPTY=",
    "SHORT=abc",
].join("\n");
const parsedEnv = secretFiles.parseSecretValues(envContent, ".env");
assert.equal(parsedEnv.includes(envSecret), true);
assert.equal(parsedEnv.includes(["abcd", "1234", "efgh"].join("")), true);
assert.equal(parsedEnv.includes("production"), false);
assert.equal(parsedEnv.includes("3000"), false);
assert.equal(parsedEnv.includes("abc"), false);
assert.equal(parsedEnv.length, 2);

// Passwords inside connection-string URLs are also collected separately, so a
// password reused in another URL is still matched.
const urlPassword = ["redis", "pw", "77"].join("_");
const connectionUrl = ["postgres", "//app"].join(":") + ":" + urlPassword + ["@db", "internal", "app"].join(".");
const parsedUrl = secretFiles.parseSecretValues("DATABASE_URL=" + connectionUrl, ".env");
assert.equal(parsedUrl.includes(connectionUrl), true);
assert.equal(parsedUrl.includes(urlPassword), true);

// PHP-style assignments are parsed from configured secret files too.
const phpPassword = ["phpPw", "918"].join("-");
const phpDefine = ["phpApi", "1234"].join("-");
const phpContent = [
    "<?php",
    "$dbPassword = \"" + phpPassword + "\";",
    "define('API_KEY', '" + phpDefine + "');",
    "const STRIPE_KEY = 'stripe12345678';",
    "$config = [",
    "    'password' => 'arraypass99',",
    "];",
    "$x = getenv('OTHER');",
].join("\n");
const parsedPhp = secretFiles.parseSecretValues(phpContent, "config.php");
assert.equal(parsedPhp.includes(phpPassword), true);
assert.equal(parsedPhp.includes(phpDefine), true);
assert.equal(parsedPhp.includes("stripe12345678"), true);
assert.equal(parsedPhp.includes("arraypass99"), true);
assert.equal(parsedPhp.some((value) => value.includes("getenv")), false);

const jsonSecret = ["json", "secret", "99"].join("-");
const parsedJson = secretFiles.parseSecretValues(
    JSON.stringify({ apiKey: jsonSecret, nested: { token: jsonSecret }, retries: 5 }),
    "secrets.json"
);
assert.equal(parsedJson.includes(jsonSecret), true);
assert.equal(parsedJson.length, 1);

/* Private keys: any PEM header must redact and raise the alarm, even when it
 * was already consumed by the known-secret rule or the footer is missing. */
const pemLabel = (parts) => parts.join(" ");
const pemBegin = (parts) => ["-----BEGIN ", pemLabel(parts), "-----"].join("");
const pemEnd = (parts) => ["-----END ", pemLabel(parts), "-----"].join("");
const PK = ["PRIVATE", "KEY"];
const RSA_PK = ["RSA", "PRIVATE", "KEY"];
const pemBody = ["MIIEvQIBADANBg", "kqhkiG9w0BAQEFAASC"].join("");

const pkBlock = [pemBegin(RSA_PK), pemBody, pemEnd(RSA_PK)].join("\n");
const pkResult = sanitizePiiPayload({ content: "key follows " + pkBlock + " trailing text" }, options);
assert.equal(pkResult.privateKeyDetected, true);
assert.equal(pkResult.findings.some((finding) => finding.category === "private_key"), true);
const pkSerialized = JSON.stringify(pkResult.value);
assert.equal(pkSerialized.includes(pemBody), false);
assert.equal(pkSerialized.includes("KEY-----"), false);
assert.equal(pkSerialized.includes("trailing text"), true);

const unterminated = pemBegin(PK) + "\n" + pemBody;
const unterminatedResult = sanitizePiiPayload(unterminated, options);
assert.equal(unterminatedResult.privateKeyDetected, true);
assert.equal(unterminatedResult.value, "<REDACTED>");

for (const label of [["ENCRYPTED", "PRIVATE", "KEY"], ["PGP", "PRIVATE", "KEY", "BLOCK"]]) {
    const variant = [pemBegin(label), pemBody, pemEnd(label)].join("\n");
    const variantResult = sanitizePiiPayload({ content: variant }, options);
    assert.equal(variantResult.privateKeyDetected, true, label.join(" "));
    assert.equal(JSON.stringify(variantResult.value).includes(pemBody), false, label.join(" "));
}

// A private key also stored in a secret file is replaced by the known-secret
// rule first; the alarm must still fire.
const knownPk = pemBegin(PK) + "\n" + pemBody;
const knownPkResult = sanitizePiiPayload({ content: knownPk }, { ...options, knownSecrets: [knownPk] });
assert.equal(knownPkResult.privateKeyDetected, true);
assert.equal(knownPkResult.findings[0].category, "file_secret");

// Prose about private keys is not a key.
const privateKeyProse = sanitizePiiPayload({
    content: "OAuth 2.0 JWT handling: the private key stays in the vault.",
}, options);
assert.equal(privateKeyProse.privateKeyDetected, false);
assert.equal(privateKeyProse.redactionCount, 0);

// Even with redaction disabled the alarm flag is raised, so the caller can shout.
const disabledScan = sanitizePiiPayload(
    { content: pemBegin(PK) + "\n" + pemBody },
    { ...options, enabled: false }
);
assert.equal(disabledScan.privateKeyDetected, true);
assert.equal(disabledScan.redactionCount, 0);

// Configured entries: files can be named directly, while wildcard entries stay
// globs and are passed to the file search exactly as written (no widening).
const envEntry = secretFiles.parseSecretFileEntry(".env");
assert.equal(envEntry.kind, "glob");
assert.equal(envEntry.resolved, ".env");
const envVariantEntry = secretFiles.parseSecretFileEntry(".env.*");
assert.equal(envVariantEntry.kind, "glob");
assert.equal(envVariantEntry.resolved, ".env.*");
const nestedNameEntry = secretFiles.parseSecretFileEntry("secrets.php");
assert.equal(nestedNameEntry.kind, "glob");
assert.equal(nestedNameEntry.resolved, "secrets.php");
const directoryGlobEntry = secretFiles.parseSecretFileEntry("config/*.json");
assert.equal(directoryGlobEntry.kind, "glob");
assert.equal(directoryGlobEntry.resolved, "config/*.json");
const directEntry = secretFiles.parseSecretFileEntry("config/secrets.php");
assert.equal(directEntry.kind, "path");
assert.equal(directEntry.resolved, "config/secrets.php");
const windowsEntry = secretFiles.parseSecretFileEntry(["E:", "Work", "app", ".env"].join("\\"));
assert.equal(windowsEntry.kind, "path");
const absoluteEntry = secretFiles.parseSecretFileEntry("/etc/app/.env");
assert.equal(absoluteEntry.kind, "path");

console.log("PII redaction tests passed");
