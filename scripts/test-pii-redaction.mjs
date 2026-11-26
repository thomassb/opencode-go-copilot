import assert from "node:assert/strict";
import { sanitizePiiPayload } from "../out/piiSanitizer.js";

const options = {
    enabled: true,
    replacement: "<REDACTED>",
    customPatterns: [],
};

const payload = sanitizePiiPayload({
    messages: [
        {
            role: "user",
            content: "Email jane.doe@example.com, key sk-abcdefghijklmnopqrstuv, password=Secret123",
        },
    ],
    authorization: "Bearer real-token",
    nested: {
        apiKey: "ghp_abcdefghijklmnopqrstuvwxyz",
        phone: "555-123-4567",
        privateIp: "192.168.1.20",
        safe: "No sensitive data",
    },
}, options);

assert.equal(payload.redactionCount > 0, true);
const serialized = JSON.stringify(payload.value);
assert.equal(serialized.includes("jane.doe@example.com"), false);
assert.equal(serialized.includes("sk-abcdefghijklmnopqrstuv"), false);
assert.equal(serialized.includes("Secret123"), false);
assert.equal(serialized.includes("ghp_abcdefghijklmnopqrstuvwxyz"), false);
assert.equal(serialized.includes("555-123-4567"), false);
assert.equal(serialized.includes("192.168.1.20"), false);
assert.equal(serialized.includes("No sensitive data"), true);
assert.equal(payload.findings.some((finding) => finding.path === "nested.apiKey"), true);
assert.equal(payload.findings.some((finding) => finding.category === "email"), true);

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

console.log("PII redaction tests passed");
