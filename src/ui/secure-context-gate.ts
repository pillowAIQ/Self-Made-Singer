// src/ui/secure-context-gate.ts — mounts the load-time secure-context block overlay.
//
// Per D-03 / AUDIO-05 this runs ON LOAD, BEFORE the 开始 toggle handler is
// attached (see src/main.ts DOMContentLoaded wiring). If the app is on an
// insecure non-localhost origin, a full-screen overlay is shown with a
// "跳转 HTTPS" button that rewrites the URL via `location.assign(toHttpsUrl(...))`.
//
// The overlay element (#secure-context-block) and the button (#to-https-btn)
// live in index.html, initially hidden. This module ONLY unhides them and
// attaches the click handler when `shouldBlock` is true — it performs NO DOM
// mutation on the localhost / HTTPS happy path.
//
// The overlay MUST cover the full viewport (position:fixed; inset:0; high
// z-index) so the user cannot reach the 开始 button while insecure (D-03
// "full-screen block page"). The styles live in src/style.css.

import {
  isSecureContextNow,
  shouldBlock,
  toHttpsUrl,
} from '../audio/secure-context';

/** Element id of the block overlay container (defined in index.html). */
const BLOCK_OVERLAY_ID = 'secure-context-block';
/** Element id of the →HTTPS button inside the overlay. */
const TO_HTTPS_BUTTON_ID = 'to-https-btn';

/**
 * Install the load-time secure-context gate. Call ONCE at DOMContentLoaded,
 * BEFORE attaching any mic-related handlers (AUDIO-05).
 *
 * - If `shouldBlock(isSecure, hostname)` is false → return early (no DOM
 *   mutation). This is the localhost + HTTPS happy path.
 * - If true → unhide the #secure-context-block overlay and attach a click
 *   handler to #to-https-btn that calls
 *   `window.location.assign(toHttpsUrl(window.location.href))`.
 *
 * If the overlay/button elements are missing from the DOM, throws a clear
 * Error (it's a markup bug — index.html must include them).
 */
export function installSecureContextGate(): void {
  const isSecure = isSecureContextNow();
  const hostname = window.location.hostname;

  if (!shouldBlock(isSecure, hostname)) {
    // Happy path: HTTPS or localhost. Do NOT touch the DOM.
    return;
  }

  const overlay = document.getElementById(BLOCK_OVERLAY_ID);
  const button = document.getElementById(TO_HTTPS_BUTTON_ID);
  if (!overlay) {
    throw new Error(
      `secure-context-gate: #${BLOCK_OVERLAY_ID} element missing from index.html`,
    );
  }
  if (!button) {
    throw new Error(
      `secure-context-gate: #${TO_HTTPS_BUTTON_ID} element missing from index.html`,
    );
  }

  // Unhide the full-screen overlay. The element is initially display:none in
  // index.html; switching to '' restores its CSS-driven display (flex).
  overlay.style.display = 'flex';

  // The →HTTPS button: rewrite http://→https://, preserve host:port:path:hash.
  // Never a hand-rolled string replace — always via the pure toHttpsUrl helper
  // (unit-tested in tests/secure-context.test.ts; T-01-07 mitigation).
  button.addEventListener('click', () => {
    window.location.assign(toHttpsUrl(window.location.href));
  });
}
