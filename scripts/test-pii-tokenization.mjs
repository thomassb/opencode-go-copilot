import assert from "node:assert/strict";

import { sanitizePiiPayload } from "../out/piiSanitizer.js";
import { PiiTokenVault, PII_TOKEN_MAX_LENGTH, createPiiTokenPattern } from "../out/piiTokens.js";

const emailA = ["jane", "acme-corp.com"].join("@");
const emailB = ["bob", "globex.io"].join("@");
const phone = ["+1", "555", "010", "0234"].join("-");
const password = ["Sec", "ret", "Pass", "123!"].join("");
const secretValue = ["s3cr3t", "value", "123"].join("-");
const knownSecret = ["db", "password", "hunter2hunter2"].join("_");
const pem = [
    ["-----BEGIN", "RSA PRIVATE KEY-----"].join(" "),
    ["MIIEv", "QIBAAKCAQEA", "testkeymaterial"].join(""),
    ["-----END", "RSA PRIVATE KEY-----"].join(" "),
].join("\n");

function optionsFor(vault) {
    return {
        enabled: true,
        replacement: "<REDACTED>",
        customPatterns: [],
        tokenize: true,
        vault,
    };
}

function tokensOf(text) {
    return [...text.matchAll(createPiiTokenPattern())].map((match) => match[0]);
}

// --- Tokens are per-value, stable, shaped as documented -------------------
const vault = new PiiTokenVault();
const options = optionsFor(vault);
const original = `Email ${emailA} twice: ${emailA}. Other: ${emailB}.`;
const result = sanitizePiiPayload({ text: original }, options);
const redacted = result.value.text;

assert.equal(result.redactionCount, 3);
assert.equal(result.tokenizedCount, 3);
assert.equal(redacted.includes(emailA), false);
assert.equal(redacted.includes(emailB), false);

const tokens = tokensOf(redacted);
assert.equal(tokens.length, 3);
assert.match(tokens[0], /^PII_EMAIL_[0-9a-f]{8}$/);
assert.equal(tokens[0], tokens[1], "the same value must reuse its token");
assert.notEqual(tokens[0], tokens[2], "different values must use different tokens");
assert.equal(tokens[0].length <= PII_TOKEN_MAX_LENGTH, true);
assert.equal(vault.size, 2);
assert.equal(vault.restoreText(redacted), original);

// Reusing the vault across requests keeps tokens stable for the session.
// First request: 3 replacements, 2 tokens created, 1 reuse. Second: 3 reuses.
const again = sanitizePiiPayload({ text: original }, options);
assert.equal(again.value.text, redacted);
assert.equal(vault.created, 2, "no new tokens for already-seen values");
assert.equal(vault.reused, 4);

// Restore is case-insensitive and single-pass.
const lowercased = redacted.replace(tokens[0], tokens[0].toLowerCase());
assert.equal(vault.restoreText(lowercased), original);

// Unknown token-shaped text and partial tokens are left alone.
assert.equal(vault.restoreText("PII_EMAIL_deadbeef"), "PII_EMAIL_deadbeef");
assert.equal(vault.restoreText("PII_EMAIL_dead"), "PII_EMAIL_dead");
const userText = "Literal PII_EMAIL_deadbeef in prose";
assert.equal(sanitizePiiPayload({ text: userText }, optionsFor(vault)).value.text, userText);

// --- Streaming restore survives every split point ------------------------
const streamSource = `Contact ${emailA} or ${emailB} now.`;
const streamRedacted = sanitizePiiPayload({ text: streamSource }, optionsFor(vault)).value.text;
const stream = vault.createStreamRestorer();
let streamed = "";
for (const char of streamRedacted) {
    streamed += stream.push(char);
}
streamed += stream.flush();
assert.equal(streamed, streamSource);
assert.equal(stream.hasPending, false);

// Text around a held-back fragment is emitted once the token completes.
const stream2 = vault.createStreamRestorer();
const token = tokensOf(streamRedacted)[0];
const split = streamRedacted.indexOf(token) + 3;
const prefix = stream2.push(streamRedacted.slice(0, split));
assert.equal(prefix.includes(token.slice(0, 3)), false);
let streamed2 = prefix + stream2.push(streamRedacted.slice(split));
streamed2 += stream2.flush();
assert.equal(streamed2, streamSource);

// --- Findings keep tokens, never values ----------------------------------
const finding = result.findings.find((item) => item.category === "email");
assert.ok(finding);
assert.equal(finding.sample.includes(emailA), false);
assert.equal(typeof finding.messageExcerpt, "string");
assert.equal(finding.messageExcerpt.includes(emailA), false);
assert.ok(tokensOf(finding.messageExcerpt).length > 0);
assert.ok(finding.contexts && finding.contexts.length > 0);

// --- Other categories and the sensitive-key branch -----------------------
const mixedVault = new PiiTokenVault();
const mixedOriginalText = "Call " + phone + ", user " + emailA + ", password: " + password;
const mixedOriginal = {
    text: mixedOriginalText,
    credentials: { apiKey: secretValue },
    custom: "Customer=ACME-12345",
};
const mixed = sanitizePiiPayload(mixedOriginal, {
    ...optionsFor(mixedVault),
    customPatterns: ["ACME-\\d+"],
});
const mixedText = mixed.value.text;
assert.match(mixedText, /PII_PHONE_[0-9a-f]{8}/);
assert.match(mixedText, /PII_EMAIL_[0-9a-f]{8}/);
assert.match(mixedText, /PII_CREDENTIAL_[0-9a-f]{8}/);
assert.match(mixed.value.custom, /PII_CUSTOM_[0-9a-f]{8}/);
assert.match(mixed.value.credentials.apiKey, /^PII_SECRET_[0-9a-f]{8}$/);
assert.equal(mixedVault.restoreText(mixedText), mixedOriginalText);
assert.deepEqual(mixedVault.restoreValue(mixed.value).value, mixedOriginal);
assert.equal(mixedVault.restoreValue(mixed.value).count, 3);

// --- Secret-file values and private keys ---------------------------------
const knownVault = new PiiTokenVault();
const knownText = "dsn=postgres://user:" + knownSecret + "@db";
const known = sanitizePiiPayload({ text: knownText }, {
    ...optionsFor(knownVault),
    knownSecrets: [knownSecret],
});
assert.match(known.value.text, /PII_SECRET_[0-9a-f]{8}/);
assert.equal(knownVault.restoreText(known.value.text), knownText);

const keyVault = new PiiTokenVault();
const key = sanitizePiiPayload({ text: pem }, optionsFor(keyVault));
assert.match(key.value.text, /PII_PRIVATE_KEY_[0-9a-f]{8}/);
assert.equal(keyVault.restoreText(key.value.text), pem);

// --- Tokenization off keeps the fixed placeholder ------------------------
const legacyVault = new PiiTokenVault();
const legacy = sanitizePiiPayload({ text: `Email ${emailA}` }, {
    enabled: true,
    replacement: "<REDACTED>",
    customPatterns: [],
    tokenize: false,
    vault: legacyVault,
});
assert.equal(legacy.value.text, "Email <REDACTED>");
assert.equal(legacy.tokenizedCount, 0);
assert.equal(legacyVault.size, 0);
assert.equal(legacyVault.restoreText("<REDACTED>"), "<REDACTED>");

console.log("PII tokenization tests passed");
