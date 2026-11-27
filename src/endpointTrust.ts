/**
 * Trust rules for remote-controlled endpoint URLs.
 *
 * The models.dev catalog is remote data: it is fetched from the official
 * source first, then from a configurable mirror, and every entry carries the
 * inference base URL. A tampered or hijacked catalog could otherwise move all
 * inference traffic — the Authorization header, the prompt and the response —
 * to a server the user never chose. Catalog-supplied URLs therefore have to
 * stay on the official hosts.
 *
 * Explicit user proxies are a separate, intentional path: they are configured
 * through the machine-scoped `piiaiproxy.inferenceBaseUrl` setting and are
 * surfaced loudly by `endpointNotice.ts`.
 */

import { OFFICIAL_INFERENCE_HOSTS } from "./endpoints";

/** Outcome of a URL trust check. `reason` is a stable machine-readable code. */
export interface EndpointTrustVerdict {
    ok: boolean;
    /** Stable rejection code (e.g. `host-not-allowlisted`). */
    reason?: string;
    /** Hostname of the inspected URL, when it could be parsed. */
    hostname?: string;
}

function parseUrl(raw: string): URL | undefined {
    try {
        return new URL(raw.trim());
    } catch {
        return undefined;
    }
}

function normalizeHostname(hostname: string): string {
    return hostname.trim().toLowerCase().replace(/\.+$/, "");
}

/**
 * Whether a hostname belongs to a local machine / private network, the only
 * places where plain HTTP is acceptable (local development proxies).
 */
export function isLocalHostname(hostname: string): boolean {
    const host = normalizeHostname(hostname).replace(/^\[|\]$/g, "");
    return host === "localhost"
        || host === "127.0.0.1"
        || host === "::1"
        || host === "0.0.0.0"
        || host.startsWith("192.168.")
        || host.startsWith("10.")
        || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

/**
 * Whether a hostname is one of the official inference hosts (or a subdomain
 * of one). Suffix checks are anchored on the dot so `opencode.ai.evil.example`
 * and `evilopencode.ai` are rejected.
 */
export function isOfficialInferenceHostname(hostname: string): boolean {
    const host = normalizeHostname(hostname);
    return OFFICIAL_INFERENCE_HOSTS.some(
        (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
}

/**
 * Validate an inference base URL supplied by the model catalog.
 *
 * Accepted: HTTPS on an allowlisted official host, without credentials,
 * explicit ports, query strings or fragments. Everything else must be
 * rejected by the caller and replaced with the official base URL.
 */
export function inspectCatalogBaseUrl(raw: string): EndpointTrustVerdict {
    const url = parseUrl(raw);
    if (!url) {
        return { ok: false, reason: "invalid-url" };
    }
    if (url.protocol !== "https:") {
        return { ok: false, reason: "not-https", hostname: url.hostname };
    }
    if (url.username || url.password) {
        return { ok: false, reason: "credentials-not-allowed", hostname: url.hostname };
    }
    if (url.port) {
        return { ok: false, reason: "explicit-port-not-allowed", hostname: url.hostname };
    }
    if (url.search || url.hash) {
        return { ok: false, reason: "query-or-fragment-not-allowed", hostname: url.hostname };
    }
    if (!isOfficialInferenceHostname(url.hostname)) {
        return { ok: false, reason: "host-not-allowlisted", hostname: url.hostname };
    }
    return { ok: true, hostname: url.hostname };
}

/**
 * Validate a catalog mirror URL from settings.
 *
 * Mirrors are metadata-only and can no longer move inference off the official
 * hosts, so any HTTPS host is accepted, plus plain HTTP for local or private
 * network mirrors. Credentials embedded in the URL are never accepted.
 */
export function inspectCatalogMirrorUrl(raw: string): EndpointTrustVerdict {
    const url = parseUrl(raw);
    if (!url) {
        return { ok: false, reason: "invalid-url" };
    }
    if (url.username || url.password) {
        return { ok: false, reason: "credentials-not-allowed", hostname: url.hostname };
    }
    if (url.protocol === "https:") {
        return { ok: true, hostname: url.hostname };
    }
    if (url.protocol === "http:" && isLocalHostname(url.hostname)) {
        return { ok: true, hostname: url.hostname };
    }
    return { ok: false, reason: "not-https", hostname: url.hostname };
}
