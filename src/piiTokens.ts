import { randomBytes } from "crypto";

/**
 * Placeholder tokens that stand in for redacted values.
 *
 * A token is `PII_<CATEGORY>_<8 hex chars>` (for example
 * `PII_EMAIL_7f3a91c2`). Tokens are deliberately synthetic: they must be
 * unique per distinct value so the value can be restored later, and they must
 * not look like real data so a failed restore stays visible. The category hint
 * keeps the model able to produce syntactically sensible output, and the random
 * suffix makes the token unguessable, so untrusted content cannot trick the
 * restore pass into materialising a value by naming a token.
 */

/** Longest label used in a category segment (`PRIVATE_KEY`). */
const TOKEN_LABEL_MAX_LENGTH = 11;

/** `PII_` + label + `_` + 8 hex characters. */
export const PII_TOKEN_MAX_LENGTH = 4 + TOKEN_LABEL_MAX_LENGTH + 1 + 8;

/** Source shared by the restore pass and the dashboard highlighter. */
export const PII_TOKEN_PATTERN_SOURCE = "PII_[A-Z0-9_]+_[0-9a-f]{8}";

/** Upper bound on remembered values; oldest entries are dropped first. */
const MAX_VAULT_ENTRIES = 10_000;

/** Build a fresh global token matcher (a new instance avoids `lastIndex` state). */
export function createPiiTokenPattern(): RegExp {
    return new RegExp(PII_TOKEN_PATTERN_SOURCE, "gi");
}

function normalizeTokenLabel(label: string): string {
    const normalized = label.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    return (normalized || "VALUE").slice(0, TOKEN_LABEL_MAX_LENGTH);
}

/**
 * In-memory, session-scoped map between restore tokens and their original
 * values.
 *
 * The vault never leaves the extension host and is never persisted: values are
 * only held so a model response can be rehydrated for the local code. Reusing
 * the token for an already-seen value keeps tokens stable across turns, which
 * preserves model coreference and provider prompt-cache prefixes.
 */
export class PiiTokenVault {
    private readonly _tokenByValue = new Map<string, string>();
    private readonly _valueByToken = new Map<string, string>();
    private _created = 0;
    private _reused = 0;

    /** Number of distinct values currently mapped. */
    get size(): number {
        return this._valueByToken.size;
    }

    /** Tokens created since activation. */
    get created(): number {
        return this._created;
    }

    /** Token lookups that reused an existing mapping. */
    get reused(): number {
        return this._reused;
    }

    /**
     * Return the token for a value, creating one on first use.
     *
     * @param categoryLabel Human-readable category embedded in the token.
     * @param original The exact text that will be restored later.
     */
    createToken(categoryLabel: string, original: string): string {
        const existing = this._tokenByValue.get(original);
        if (existing !== undefined) {
            this._reused++;
            return existing;
        }

        const label = normalizeTokenLabel(categoryLabel);
        let token: string;
        do {
            token = `PII_${label}_${randomBytes(4).toString("hex")}`;
        } while (this._valueByToken.has(token.toLowerCase()));

        this._tokenByValue.set(original, token);
        this._valueByToken.set(token.toLowerCase(), original);
        this._created++;
        this._evictOverflow();
        return token;
    }

    /**
     * Replace every known token in a string. Unknown token-shaped text and
     * partial tokens are left untouched; replacement is single-pass, so a
     * restored value is never re-scanned.
     */
    restoreText(text: string): string {
        if (!text || this._valueByToken.size === 0) {
            return text;
        }
        return text.replace(createPiiTokenPattern(), (match) => this._valueByToken.get(match.toLowerCase()) ?? match);
    }

    /**
     * Restore tokens inside an arbitrary JSON-like value.
     *
     * @returns The restored value plus the number of strings that changed.
     */
    restoreValue(value: unknown): { value: unknown; count: number } {
        if (typeof value === "string") {
            const restored = this.restoreText(value);
            return { value: restored, count: restored === value ? 0 : 1 };
        }
        if (Array.isArray(value)) {
            let count = 0;
            const restored = value.map((item) => {
                const result = this.restoreValue(item);
                count += result.count;
                return result.value;
            });
            return { value: restored, count };
        }
        if (value && typeof value === "object") {
            let count = 0;
            const restored: Record<string, unknown> = {};
            for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
                const result = this.restoreValue(child);
                count += result.count;
                restored[key] = result.value;
            }
            return { value: restored, count };
        }
        return { value, count: 0 };
    }

    /** Create a stream-safe restorer bound to the vault's current mapping. */
    createStreamRestorer(): PiiStreamRestorer {
        return new PiiStreamRestorer(this);
    }

    /** Drop every mapping, e.g. after a secret-file rotation. */
    clear(): void {
        this._tokenByValue.clear();
        this._valueByToken.clear();
        this._created = 0;
        this._reused = 0;
    }

    private _evictOverflow(): void {
        while (this._valueByToken.size > MAX_VAULT_ENTRIES) {
            const oldest = this._tokenByValue.keys().next();
            if (oldest.done) {
                return;
            }
            const value = oldest.value;
            const token = this._tokenByValue.get(value);
            this._tokenByValue.delete(value);
            if (token) {
                this._valueByToken.delete(token.toLowerCase());
            }
        }
    }
}

/**
 * Restore tokens from a streamed response.
 *
 * A token can be split across two deltas, so the tail of the buffer is held
 * back while it could still become a token. The held text is emitted by the
 * next push that completes it, or by {@link flush} at the end of the stream.
 */
export class PiiStreamRestorer {
    private _buffer = "";

    constructor(private readonly _vault: PiiTokenVault) { }

    /** Feed a streamed delta and return the text that is safe to report now. */
    push(delta: string): string {
        if (!delta) {
            return "";
        }
        this._buffer += delta;
        const holdStart = this._holdStart();
        if (holdStart >= this._buffer.length) {
            // Nothing can be a partial token, so the whole buffer is safe.
            const emit = this._buffer;
            this._buffer = "";
            return this._vault.restoreText(emit);
        }
        if (holdStart <= 0) {
            // The buffer may still become a token; emit nothing yet.
            return "";
        }
        const emit = this._buffer.slice(0, holdStart);
        this._buffer = this._buffer.slice(holdStart);
        return this._vault.restoreText(emit);
    }

    /** Emit any text still held back, restoring complete tokens in it. */
    flush(): string {
        const emit = this._buffer;
        this._buffer = "";
        return this._vault.restoreText(emit);
    }

    /** Whether text is currently held back. */
    get hasPending(): boolean {
        return this._buffer.length > 0;
    }

    /**
     * Index from which the buffer must be held: the last `PII_` that is not
     * already a complete token, or a trailing fragment of the `PII_` prefix.
     */
    private _holdStart(): number {
        const text = this._buffer;
        const lower = text.toLowerCase();
        const index = lower.lastIndexOf("pii_");
        if (index >= 0 && index >= text.length - PII_TOKEN_MAX_LENGTH) {
            const rest = text.slice(index);
            if (/^PII_[A-Za-z0-9_]+_[0-9a-fA-F]{8}/.test(rest)) {
                return text.length;
            }
            return index;
        }

        for (const prefix of ["pii", "pi", "p"] as const) {
            if (!lower.endsWith(prefix)) {
                continue;
            }
            const start = text.length - prefix.length;
            // Only a fragment at a word boundary can begin a token; a trailing
            // "P" inside ordinary prose (e.g. "HTTP") must not be delayed.
            if (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1])) {
                continue;
            }
            return start;
        }
        return text.length;
    }
}

/** Session-scoped vault shared by outbound redaction and response restore. */
export const piiTokenVault = new PiiTokenVault();
