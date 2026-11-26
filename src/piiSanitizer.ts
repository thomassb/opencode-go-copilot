export interface PiiRedactionOptions {
    enabled: boolean;
    replacement: string;
    customPatterns: readonly string[];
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
    | "custom";

export interface PiiFinding {
    category: PiiCategory;
    path: string;
    count: number;
}

export interface PiiSanitizationResult<T> {
    value: T;
    redactionCount: number;
    findings: PiiFinding[];
}

const SENSITIVE_KEY_PATTERN =
    /(^|_|-)(api(?:_|-)?key|access(?:_|-)?token|auth(?:orization)?|bearer|client(?:_|-)?secret|cookie|credential|password|passwd|private(?:_|-)?key|secret|token)($|_|-)/i;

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

function redactString(
    input: string,
    replacement: string,
    customPatterns: readonly string[]
): { value: string; findings: PiiFinding[] } {
    let value = input;
    const findings: PiiFinding[] = [];

    const replace = (pattern: RegExp, category: PiiCategory, preservePrefix = false): void => {
        const regex = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
        let count = 0;
        value = value.replace(regex, (...args: unknown[]) => {
            count++;
            if (preservePrefix) {
                const matched = args[0];
                if (typeof matched === "string") {
                    const separatorIndex = matched.search(/[:=]/);
                    if (separatorIndex >= 0) {
                        const prefix = matched.slice(0, separatorIndex + 1);
                        return `${prefix}${matched.slice(separatorIndex + 1).replace(/^[ \t]*[^,;\s"}]+/, ` ${replacement}`)}`;
                    }
                }
            }
            return replacement;
        });
        if (count > 0) {
            findings.push({ category, path: "", count });
        }
    };

    replace(/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/gi, "private_key");
    replace(/\beyJ[a-zA-Z0-9]{8,}\.[a-zA-Z0-9]{8,}\.[a-zA-Z0-9]+\b/g, "jwt");
    replace(/\bBearer\s+[a-zA-Z0-9._~+/=]+\b/gi, "authentication");
    replace(/\b(?:sk-[a-zA-Z0-9]{20,}|gh[pousr]_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9]{20,}|xox[baprs]-[a-zA-Z0-9]{10,}|AKIA[A-Z0-9]{16})\b/g, "api_key");
    replace(/\b(?:api(?:_|-)?key|access(?:_|-)?key|secret(?:_|-)?key|client(?:_|-)?secret|access(?:_|-)?token|auth(?:_|-)?token|password|passwd|authorization|cookie)\b\s*[:=]\s*[^\s,;"'}]+/gi, "authentication", true);
    replace(/\b[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}\b/gi, "email");
    replace(/\b(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]\d{4}\b/g, "phone");
    replace(/\b\d{3}-\d{2}-\d{4}\b/g, "ssn");
    replace(/\b(?:\d[- ]*?){13,19}\b/g, "payment_card");

    const privateIpv4 =
        /\b(?:(?:10|127)\.\d{1,3}\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b/g;
    replace(privateIpv4, "private_ip");

    for (const source of customPatterns) {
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

    return { value, findings };
}

/** Remove PII and secret-like values from a request payload recursively. */
export function sanitizePiiPayload<T>(
    input: T,
    options: PiiRedactionOptions
): PiiSanitizationResult<T> {
    if (!options.enabled) {
        return { value: input, redactionCount: 0, findings: [] };
    }

    let redactionCount = 0;
    const findings: PiiFinding[] = [];

    const mergeFinding = (category: PiiCategory, path: string, count: number): void => {
        if (count <= 0) return;
        const existing = findings.find((finding) => finding.category === category && finding.path === path);
        if (existing) existing.count += count;
        else findings.push({ category, path, count });
    };

    const sanitize = (value: unknown, path: string): unknown => {
        if (typeof value === "string") {
            const result = redactString(value, options.replacement, options.customPatterns);
            for (const finding of result.findings) {
                redactionCount += finding.count;
                mergeFinding(finding.category, path, finding.count);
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
                    if (child.trim()) {
                        output[key] = options.replacement;
                        redactionCount++;
                        mergeFinding("secret", childPath, 1);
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

    return { value: sanitize(input, "") as T, redactionCount, findings };
}
