import type { PiiTokenVault } from "./piiTokens";

/** Minimum/maximum length of a file-derived secret worth matching. */
const KNOWN_SECRET_MIN_LENGTH = 6;
const KNOWN_SECRET_MAX_LENGTH = 512;

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Build a single alternation matcher for values loaded from secret files.
 * Longest values come first so a secret containing another is replaced whole.
 */
export function buildKnownSecretMatcher(values: readonly string[]): RegExp | undefined {
    const unique = [...new Set(
        values
            .map((value) => value.trim())
            .filter((value) => value.length >= KNOWN_SECRET_MIN_LENGTH && value.length <= KNOWN_SECRET_MAX_LENGTH)
    )].sort((left, right) => right.length - left.length);
    if (unique.length === 0) {
        return undefined;
    }
    try {
        return new RegExp(unique.map(escapeRegExp).join("|"), "g");
    } catch {
        return undefined;
    }
}

export interface PiiRedactionOptions {
    enabled: boolean;
    replacement: string;
    customPatterns: readonly string[];
    /**
     * Literal values drawn from `.env`-style secret files. Any occurrence is
     * replaced wherever it appears, regardless of the surrounding key name.
     */
    knownSecrets?: readonly string[];
    /**
     * Replace matches with unique per-value tokens (`PII_EMAIL_7f3a91c2`)
     * instead of the fixed replacement, so responses can be restored later.
     * Requires {@link vault}; has no effect without one.
     */
    tokenize?: boolean;
    /** Session-scoped token map used when {@link tokenize} is enabled. */
    vault?: PiiTokenVault;
}

export type PiiCategory =
    | "api_key"
    | "authentication"
    | "private_key"
    | "jwt"
    | "email"
    | "phone"
    | "ssn"
    | "payment_card"
    | "private_ip"
    | "secret"
    | "file_secret"
    | "custom";

/** Category segment embedded in restore tokens. */
const TOKEN_CATEGORY_LABELS: Record<PiiCategory, string> = {
    api_key: "API_KEY",
    authentication: "CREDENTIAL",
    private_key: "PRIVATE_KEY",
    jwt: "JWT",
    email: "EMAIL",
    phone: "PHONE",
    ssn: "SSN",
    payment_card: "CARD",
    private_ip: "IP",
    secret: "SECRET",
    file_secret: "SECRET",
    custom: "CUSTOM",
};

export interface PiiFinding {
    category: PiiCategory;
    path: string;
    count: number;
    /**
     * Masked sample of the matched text (edge characters kept, separators
     * preserved, everything else collapsed to `*`). Lets users judge whether a
     * detection is real without persisting the original value.
     */
    sample?: string;
    /**
     * Up to two snippets of surrounding text taken from the redacted payload,
     * with the match replaced by the configured placeholder. Never contains the
     * original value, but shows whether the hit sits in prose, code, a config
     * value or the like.
     */
    contexts?: string[];
    /**
     * Redacted text of the whole value containing the hit (the message body,
     * tool result, header value, and so on), with every match replaced by the
     * configured placeholder. Centred on the first hit and truncated when
     * longer than {@link EXCERPT_MAX_CHARS}, so the position stays visible even
     * in a long conversation turn.
     */
    messageExcerpt?: string;
}

export interface PiiSanitizationResult<T> {
    value: T;
    redactionCount: number;
    /** Replacements that used a restore token (0 when tokenization is off). */
    tokenizedCount: number;
    findings: PiiFinding[];
    /**
     * True when a PEM private-key header (`-----BEGIN … PRIVATE KEY-----`) was
     * present anywhere in the payload, even if another rule consumed it first
     * or the block was truncated. Used for the loud private-key alarm.
     */
    privateKeyDetected: boolean;
}

const SENSITIVE_KEY_PATTERN =
    /(^|_|-)(api(?:_|-)?key|access(?:_|-)?token|auth(?:orization)?|bearer|client(?:_|-)?secret|cookie|credential|password|passwd|private(?:_|-)?key|secret|token)($|_|-)/i;

/** Characters kept visible in masked samples because they reveal the shape. */
const SAMPLE_SEPARATORS = /[@.:/\\_=+-]/;

/** Maximum number of surrounding-context snippets kept per string. */
const MAX_CONTEXTS = 2;

/** Characters of context kept on each side of a redacted match. */
const CONTEXT_WINDOW = 60;

/** Upper bound for one context snippet. */
const CONTEXT_MAX_CHARS = 160;

/** Upper bound for the per-finding redacted message excerpt. */
const EXCERPT_MAX_CHARS = 600;

/**
 * PEM private-key labels, covering `PRIVATE KEY`, `RSA PRIVATE KEY`,
 * `ENCRYPTED PRIVATE KEY`, `OPENSSH PRIVATE KEY` and `PGP PRIVATE KEY BLOCK`.
 */
const PRIVATE_KEY_LABEL = "(?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?";

const PRIVATE_KEY_BLOCK = new RegExp(
    `-----BEGIN ${PRIVATE_KEY_LABEL}-----[\\s\\S]*?-----END ${PRIVATE_KEY_LABEL}-----`,
    "gi"
);

/**
 * A header with no footer still means key material leaked, so everything from
 * the header onwards is redacted.
 */
const PRIVATE_KEY_UNTERMINATED = new RegExp(
    `-----BEGIN ${PRIVATE_KEY_LABEL}-----[\\s\\S]*$`,
    "i"
);

const PRIVATE_KEY_HEADER = new RegExp(`-----BEGIN ${PRIVATE_KEY_LABEL}-----`, "i");

/**
 * Whether text contains a PEM private-key header, even without a footer.
 * The header alone is enough to treat the payload as a leaked key.
 */
export function containsPrivateKeyHeader(text: string): boolean {
    return PRIVATE_KEY_HEADER.test(text);
}

/**
 * Build a masked sample of a matched value for log/dashboard diagnostics.
 *
 * Keeps the first and last few characters (none for very short values) and
 * separators such as `@`, `.`, `-` so the shape stays recognisable, and
 * collapses every masked run into a single `*`.
 */
function maskMatch(matched: string): string {
    const text = matched.trim();
    if (!text) {
        return "";
    }
    const chars = [...text];
    const edge = chars.length >= 10 ? 3 : chars.length >= 6 ? 2 : 1;
    let output = "";
    let masked = false;
    for (let i = 0; i < chars.length; i++) {
        const char = chars[i];
        const visible = i < edge || i >= chars.length - edge || SAMPLE_SEPARATORS.test(char);
        if (visible) {
            if (masked) {
                output += "*";
                masked = false;
            }
            output += char;
        } else {
            masked = true;
        }
    }
    if (masked) {
        output += "*";
    }
    return output;
}

/**
 * Collect snippets around each replacement placeholder in the fully redacted
 * string, so the surrounding context can be shown without any original value.
 */
function buildContexts(redacted: string, placeholders: readonly string[]): string[] {
    const contexts: string[] = [];
    const terms = [...new Set(placeholders.filter(Boolean))];
    if (terms.length === 0) {
        return contexts;
    }
    let from = 0;
    while (contexts.length < MAX_CONTEXTS) {
        let index = -1;
        let term = "";
        for (const candidate of terms) {
            const at = redacted.indexOf(candidate, from);
            if (at >= 0 && (index < 0 || at < index)) {
                index = at;
                term = candidate;
            }
        }
        if (index < 0) {
            break;
        }
        const start = Math.max(0, index - CONTEXT_WINDOW);
        const end = Math.min(redacted.length, index + term.length + CONTEXT_WINDOW);
        const snippet = [
            start > 0 ? "…" : "",
            redacted.slice(start, index),
            term,
            redacted.slice(index + term.length, end),
            end < redacted.length ? "…" : "",
        ].join("").replace(/\s+/g, " ");
        contexts.push(snippet.length > CONTEXT_MAX_CHARS ? `${snippet.slice(0, CONTEXT_MAX_CHARS)}…` : snippet);
        from = index + term.length;
    }
    return contexts;
}

/** Build a redacted excerpt centred on the first placeholder of a value. */
function buildExcerpt(redacted: string, placeholders: readonly string[]): string {
    if (redacted.length <= EXCERPT_MAX_CHARS) {
        return redacted;
    }
    let index = -1;
    let term = "";
    for (const candidate of placeholders) {
        if (!candidate) continue;
        const at = redacted.indexOf(candidate);
        if (at >= 0 && (index < 0 || at < index)) {
            index = at;
            term = candidate;
        }
    }
    if (index < 0) {
        return `${redacted.slice(0, EXCERPT_MAX_CHARS)}…`;
    }
    const half = Math.max(0, Math.floor((EXCERPT_MAX_CHARS - term.length) / 2));
    const start = Math.max(0, index - half);
    const end = Math.min(redacted.length, start + EXCERPT_MAX_CHARS);
    return `${start > 0 ? "…" : ""}${redacted.slice(start, end)}${end < redacted.length ? "…" : ""}`;
}

function isSensitiveKey(key: string): boolean {
    const normalized = key
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .replace(/[^A-Za-z0-9]+/g, "_")
        .toLowerCase();
    return SENSITIVE_KEY_PATTERN.test(normalized) ||
        normalized === "apikey" ||
        normalized === "authorization" ||
        normalized === "accesstoken" ||
        normalized === "authtoken" ||
        normalized === "clientsecret";
}

/** Reserved top-level/second-level names that can never receive mail (RFC 2606/6761). */
const RESERVED_EMAIL_DOMAIN = /(?:^|\.)(?:example\.(?:com|org|net)|test|invalid|localhost)$/i;

/** TypeScript/JavaScript type names, which are annotations rather than values. */
const TYPE_VALUE_PATTERN = /^(?:string|number|boolean|bigint|symbol|object|unknown|any|never|void|null|undefined|true|false)$/i;

/** Keep documentation and test fixtures on reserved domains out of the findings. */
function isReportableEmail(matched: string): boolean {
    const at = matched.lastIndexOf("@");
    if (at < 0) {
        return false;
    }
    return !RESERVED_EMAIL_DOMAIN.test(matched.slice(at + 1));
}

/**
 * Whether a `key: value` right-hand side looks like an actual credential
 * rather than a type annotation, a variable reference or an env lookup.
 *
 * Without this, code such as `apiKey: string` or `apiKey: process.env.KEY`
 * is rewritten to `apiKey: <REDACTED>`, which corrupts the code sent to the
 * model instead of protecting a secret.
 */
function isCredentialValue(rawValue: string): boolean {
    const value = rawValue.trim().replace(/^[`'"]+|[`'"]+$/g, "");
    if (!value) {
        return false;
    }
    if (TYPE_VALUE_PATTERN.test(value)) {
        return false;
    }
    if (AUTH_SCHEME_VALUE.test(value)) {
        return false;
    }
    // Type expressions (`A | B`, `Record<...>`, `string[]`) and calls.
    if (/[|&<>[\]()]/.test(value)) {
        return false;
    }
    // Dotted references such as `process.env.OPENAI_API_KEY` or `this.config.key`.
    if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(value)) {
        return false;
    }
    // Bare identifiers (`string`, `config`, `secret`) and ENV_VAR names,
    // unless long enough to be an opaque token.
    if (/^[a-z_$][\w$]*$/.test(value) && !/\d/.test(value) && value.length < 16) {
        return false;
    }
    if (/^[A-Z_][A-Z0-9_]*$/.test(value) && !/\d/.test(value)) {
        return false;
    }
    return true;
}

/** Auth scheme words that follow `Authorization:` and are not secrets. */
const AUTH_SCHEME_VALUE = /^(?:bearer|basic|digest|negotiate|ntlm|token)$/i;

/**
 * Whether a `Bearer` credential looks like a token rather than an English word.
 *
 * Prose such as "OAuth 2.0 JWT Bearer Flow for the Salesforce integration" must
 * not be touched, so short words are ignored and longer values need a digit or
 * symbol to qualify.
 */
function isBearerToken(matched: string): boolean {
    if (matched.length < 16) {
        return false;
    }
    return /[\d_~+/-]/.test(matched) || matched.length >= 32;
}

/** Credential keywords as they appear at the end of an assignment key. */
const CREDENTIAL_KEYWORD_SUFFIX = /(?:api(?:_|-)?key|access(?:_|-)?key|secret(?:_|-)?key|client(?:_|-)?secret|access(?:_|-)?token|auth(?:_|-)?token|password|passwd|authorization|cookie)$/i;

/** `key: value` / `key=value` match accepted only when the value is credential-like. */
function isCredentialAssignment(matched: string): boolean {
    const separator = matched.search(/[:=]/);
    if (separator < 0) {
        return false;
    }
    const key = matched.slice(0, separator).trim();
    const value = matched.slice(separator + 1);
    // Qualified names (DB_PASSWORD, OPENAI_API_KEY, AWS_SECRET_ACCESS_KEY) come
    // from environment files or config, where any non-empty value is a secret.
    // A bare keyword may instead be a TypeScript annotation, so it goes through
    // the stricter value heuristic.
    const keyword = CREDENTIAL_KEYWORD_SUFFIX.exec(key)?.[0] ?? "";
    if (keyword && key.length > keyword.length) {
        return value.trim().length > 0;
    }
    return isCredentialValue(value);
}

/**
 * Luhn checksum over a digit string, used to keep the payment-card rule from
 * flagging arbitrary 13-19 digit runs (IDs, hashes, timestamps, filenames).
 */
function passesLuhn(digits: string): boolean {
    let sum = 0;
    let double = false;
    for (let index = digits.length - 1; index >= 0; index--) {
        let value = digits.charCodeAt(index) - 48;
        if (double) {
            value *= 2;
            if (value > 9) {
                value -= 9;
            }
        }
        sum += value;
        double = !double;
    }
    return sum % 10 === 0;
}

/** Whether a matched digit run is a plausible card number (length + checksum). */
function isPaymentCard(matched: string): boolean {
    const digits = matched.replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19) {
        return false;
    }
    // Padding and placeholder runs (0000…, 1111…) pass Luhn but are not cards.
    if (/^(\d)\1+$/.test(digits) || digits.startsWith("0")) {
        return false;
    }
    return passesLuhn(digits);
}

/** Mask for file-derived secrets: reveal only the length, never edge characters. */
function maskKnownSecret(matched: string): string {
    const length = matched.trim().length;
    return `${"*".repeat(Math.min(length, 8))} (${length} chars)`;
}

function redactString(
    input: string,
    options: PiiRedactionOptions,
    knownSecretMatcher?: RegExp
): {
    value: string;
    findings: PiiFinding[];
    contexts: string[];
    excerpt: string;
    privateKeyDetected: boolean;
    tokenizedCount: number;
} {
    let value = input;
    const findings: PiiFinding[] = [];
    const privateKeyDetected = containsPrivateKeyHeader(input);
    const tokenize = options.tokenize === true && options.vault !== undefined;
    const tokens: string[] = [];
    let tokenizedCount = 0;

    const placeholderFor = (category: PiiCategory, original: string): string => {
        if (!tokenize) {
            return options.replacement;
        }
        const token = options.vault!.createToken(TOKEN_CATEGORY_LABELS[category], original);
        tokens.push(token);
        tokenizedCount++;
        return token;
    };

    const replace = (
        pattern: RegExp,
        category: PiiCategory,
        preservePrefix = false,
        accept?: (matched: string) => boolean,
        sampleOf: (matched: string) => string = maskMatch
    ): void => {
        const regex = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
        let count = 0;
        let sample: string | undefined;
        value = value.replace(regex, (...args: unknown[]) => {
            const match = args[0];
            if (accept && typeof match === "string" && !accept(match)) {
                return match;
            }
            count++;
            if (sample === undefined && typeof match === "string") {
                sample = sampleOf(match);
            }
            if (preservePrefix) {
                const matched = args[0];
                if (typeof matched === "string") {
                    const separatorIndex = matched.search(/[:=]/);
                    if (separatorIndex >= 0) {
                        const prefix = matched.slice(0, separatorIndex + 1);
                        const rawValue = matched.slice(separatorIndex + 1);
                        const valueMatch = /^[ \t]*(?:"([^"]*)"|'([^']*)'|([^,;\s"}]+))/.exec(rawValue);
                        const original = valueMatch?.[1] ?? valueMatch?.[2] ?? valueMatch?.[3] ?? rawValue.trim();
                        const placeholder = original ? placeholderFor(category, original) : options.replacement;
                        const rest = rawValue.replace(/^[ \t]*(?:"[^"]*"|'[^']*'|[^,;\s"}]+)/, ` ${placeholder}`);
                        return `${prefix}${rest}`;
                    }
                }
            }
            return typeof match === "string" && match.length > 0
                ? placeholderFor(category, match)
                : options.replacement;
        });
        if (count > 0) {
            findings.push({ category, path: "", count, ...(sample ? { sample } : {}) });
        }
    };

    if (knownSecretMatcher) {
        replace(knownSecretMatcher, "file_secret", false, undefined, maskKnownSecret);
    }

    replace(PRIVATE_KEY_BLOCK, "private_key");
    replace(PRIVATE_KEY_UNTERMINATED, "private_key");
    replace(/\beyJ[a-zA-Z0-9]{8,}\.[a-zA-Z0-9]{8,}\.[a-zA-Z0-9]+\b/g, "jwt");
    replace(/(?<=\bBearer\s+)[A-Za-z0-9_~+/-]{16,}=*(?![A-Za-z0-9])/gi, "authentication", false, isBearerToken);
    replace(/\b(?:sk-[a-zA-Z0-9]{20,}|gh[pousr]_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9]{20,}|xox[baprs]-[a-zA-Z0-9]{10,}|AKIA[A-Z0-9]{16})\b/g, "api_key");
    replace(/(?<![A-Za-z0-9])(?:[A-Za-z0-9]+[_-])*(?:api(?:_|-)?key|access(?:_|-)?key|secret(?:_|-)?key|client(?:_|-)?secret|access(?:_|-)?token|auth(?:_|-)?token|password|passwd|authorization|cookie)\b\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;"'}]+)/gi, "authentication", true, isCredentialAssignment);
    replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "email", false, isReportableEmail);
    replace(/\b(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]\d{4}\b/g, "phone");
    replace(/\b\d{3}-\d{2}-\d{4}\b/g, "ssn");
    replace(/\b(?:\d[- ]*?){13,19}\b/g, "payment_card", false, isPaymentCard);

    const privateIpv4 =
        /\b(?:(?:10|127)\.\d{1,3}\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b/g;
    replace(privateIpv4, "private_ip");

    for (const source of options.customPatterns) {
        if (!source.trim()) {
            continue;
        }
        try {
            replace(new RegExp(source, "gi"), "custom");
        } catch {
            // Invalid user patterns are ignored; VS Code configuration validation
            // is not assumed to prevent bad regular expressions.
        }
    }

    const placeholders = tokenize
        ? [...new Set(tokens)]
        : [options.replacement].filter(Boolean);

    return {
        value,
        findings,
        contexts: buildContexts(value, placeholders),
        excerpt: buildExcerpt(value, placeholders),
        privateKeyDetected,
        tokenizedCount,
    };
}

/** Best-effort marker check for payloads that are not walked (redaction off). */
function payloadHasPrivateKey(input: unknown): boolean {
    if (typeof input === "string") {
        return containsPrivateKeyHeader(input);
    }
    try {
        const serialised = JSON.stringify(input);
        return typeof serialised === "string" && containsPrivateKeyHeader(serialised);
    } catch {
        return false;
    }
}

/** Remove PII and secret-like values from a request payload recursively. */
export function sanitizePiiPayload<T>(
    input: T,
    options: PiiRedactionOptions
): PiiSanitizationResult<T> {
    if (!options.enabled) {
        return {
            value: input,
            redactionCount: 0,
            tokenizedCount: 0,
            findings: [],
            privateKeyDetected: payloadHasPrivateKey(input),
        };
    }

    let redactionCount = 0;
    let tokenizedCount = 0;
    let privateKeyDetected = false;
    const tokenize = options.tokenize === true && options.vault !== undefined;
    const findings: PiiFinding[] = [];
    const knownSecretMatcher = options.knownSecrets?.length
        ? buildKnownSecretMatcher(options.knownSecrets)
        : undefined;

    const mergeFinding = (
        category: PiiCategory,
        path: string,
        count: number,
        sample?: string,
        contexts?: string[],
        excerpt?: string
    ): void => {
        if (count <= 0) return;
        const existing = findings.find((finding) => finding.category === category && finding.path === path);
        if (existing) {
            existing.count += count;
            if (!existing.sample && sample) existing.sample = sample;
            if (!existing.messageExcerpt && excerpt) existing.messageExcerpt = excerpt;
            if (contexts?.length) {
                existing.contexts = [...(existing.contexts ?? []), ...contexts].slice(0, MAX_CONTEXTS);
            }
        } else {
            findings.push({
                category,
                path,
                count,
                ...(sample ? { sample } : {}),
                ...(contexts?.length ? { contexts: contexts.slice(0, MAX_CONTEXTS) } : {}),
                ...(excerpt ? { messageExcerpt: excerpt } : {}),
            });
        }
    };

    const sanitize = (value: unknown, path: string): unknown => {
        if (typeof value === "string") {
            const result = redactString(value, options, knownSecretMatcher);
            privateKeyDetected ||= result.privateKeyDetected;
            tokenizedCount += result.tokenizedCount;
            for (const finding of result.findings) {
                redactionCount += finding.count;
                mergeFinding(finding.category, path, finding.count, finding.sample, result.contexts, result.excerpt);
            }
            return result.value;
        }
        if (Array.isArray(value)) {
            return value.map((item, index) => sanitize(item, `${path}[${index}]`));
        }
        if (value && typeof value === "object") {
            const output: Record<string, unknown> = {};
            for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
                const childPath = path ? `${path}.${key}` : key;
                if (isSensitiveKey(key) && typeof child === "string") {
                    if (containsPrivateKeyHeader(child)) {
                        privateKeyDetected = true;
                    }
                    if (child.trim()) {
                        const placeholder = tokenize
                            ? options.vault!.createToken(TOKEN_CATEGORY_LABELS.secret, child)
                            : options.replacement;
                        if (tokenize) {
                            tokenizedCount++;
                        }
                        output[key] = placeholder;
                        redactionCount++;
                        mergeFinding("secret", childPath, 1, maskMatch(child), undefined, placeholder);
                    } else {
                        output[key] = child;
                    }
                } else {
                    output[key] = sanitize(child, childPath);
                }
            }
            return output;
        }
        return value;
    };

    return {
        value: sanitize(input, "") as T,
        redactionCount,
        tokenizedCount,
        findings,
        privateKeyDetected,
    };
}
