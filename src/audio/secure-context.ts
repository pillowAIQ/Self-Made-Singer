// src/audio/secure-context.ts — load-time secure-context gate logic (D-03 / AUDIO-05).
//
// Per D-03 the app checks `isSecureContext` ON LOAD (not lazily at the 开始
// click). If insecure AND non-localhost → a full-screen block overlay with a
// "跳转 HTTPS" button (rewrites http://→https://). localhost is NEVER blocked.
//
// Per RESEARCH §Anti-Patterns we use the global `isSecureContext` — we do NOT
// hand-roll a `location.protocol === 'https:'` check (isSecureContext correctly
// exempts localhost and handles other secure-context edge cases like
// file:// — which we don't rely on here, but it's the right primitive).
//
// Three exports:
//   - isSecureContextNow(): thin wrapper over the global isSecureContext.
//     Exists so the gate logic is unit-testable without mutating window.
//   - toHttpsUrl(href): pure string transform (http:// → https://).
//   - shouldBlock(isSecure, hostname): pure decision fn with localhost exemption.
//
// The DOM-overlay wiring lives in src/ui/secure-context-gate.ts; this module
// holds only the pure decision logic so it is trivially unit-testable.

/**
 * Thin wrapper over the global `isSecureContext`.
 *
 * The wrapper exists so callers (and tests) can reference a single named
 * function instead of reaching for the bare global, and so the gate module
 * can be reasoned about without touching `window`. We read the global HERE
 * only — never parse `location.protocol` (RESEARCH §Anti-Patterns).
 */
export function isSecureContextNow(): boolean {
  // `isSecureContext` is a boolean global available on window and worklet
  // scopes. We cast through unknown because the TS DOM lib types it on
  // `Window`, not as a bare global — but it IS a bare global at runtime.
  return (
    globalThis as unknown as { isSecureContext?: boolean }
  ).isSecureContext === true;
}

/**
 * The set of hostnames that are exempt from the secure-context block even when
 * `isSecureContext === false`. D-03 mandates localhost is never blocked.
 *
 * `localhost` covers the dev server's default hostname; `127.0.0.1` is the
 * IPv4 loopback (some users hit the dev server via 127.0.0.1 explicitly);
 * `[::1]` is the IPv6 loopback (bracketed form as it appears in URLs).
 *
 * IMPORTANT: this is exact-match only. `localhost.example.com` is NOT exempt.
 */
const LOCALHOST_EXEMPTIONS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
]);

/**
 * Pure decision fn: should the load-time gate block the user from the app?
 *
 * Returns `true` iff `isSecure === false` AND `hostname` is NOT one of the
 * localhost exemptions. This is the localhost exemption mandated by D-03.
 *
 * Kept pure (takes inputs, returns boolean, touches nothing) so the gate
 * logic is unit-testable by injecting fakes — do NOT mutate `window` in tests.
 */
export function shouldBlock(isSecure: boolean, hostname: string): boolean {
  if (isSecure) return false;
  if (LOCALHOST_EXEMPTIONS.has(hostname)) return false;
  return true;
}

/**
 * Pure string transform: rewrite an `http://` URL to `https://`, preserving
 * host, port, path, query, and hash. Idempotent on already-`https://` URLs.
 *
 * For any non-`http(s)://` scheme (e.g. `file://`, `about:blank`, `data:`),
 * throws `Error('secure-context: cannot rewrite non-http URL')`. We throw
 * rather than return the input unchanged so a bug that feeds a garbage URL
 * to the →HTTPS button surfaces immediately instead of silently looping.
 *
 * Used by the →HTTPS button handler:
 *   `location.assign(toHttpsUrl(location.href))`.
 */
export function toHttpsUrl(href: string): string {
  if (href.startsWith('https://')) {
    return href; // idempotent
  }
  if (href.startsWith('http://')) {
    // Replace ONLY the scheme prefix; everything after (host:port/path?query#hash)
    // is preserved verbatim.
    return 'https://' + href.slice('http://'.length);
  }
  throw new Error(
    'secure-context: cannot rewrite non-http URL (got: ' + href + ')',
  );
}
