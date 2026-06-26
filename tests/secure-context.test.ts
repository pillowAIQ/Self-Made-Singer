// @vitest-environment node
//
// tests/secure-context.test.ts — Wave 0 unit tests for the secure-context gate.
//
// Per VALIDATION.md §Wave 0 Requirements and 01-02-PLAN.md Task 1, this file
// covers AUDIO-05 / D-03: the load-time isSecureContext gate logic.
//
// The test surface is the THREE pure / near-pure functions in
// src/audio/secure-context.ts:
//   - toHttpsUrl(href): pure string transform (http:// → https://).
//   - shouldBlock(isSecure, hostname): pure decision fn with localhost exemption.
//   - isSecureContextNow(): thin wrapper over the global isSecureContext
//     (tested by injecting a fake through shouldBlock, NOT by mutating window).
//
// The DOM-overlay wiring (installSecureContextGate) is verified manually in
// Task 3's desktop smoke + Task 4's real-device SC4 checklist — it is NOT a
// unit-test surface (it touches real window.location / DOM).

import { describe, it, expect } from 'vitest';
import { toHttpsUrl, shouldBlock } from '../src/audio/secure-context';

describe('toHttpsUrl', () => {
  it('rewrites http:// prefix to https://', () => {
    expect(toHttpsUrl('http://example.com/')).toBe('https://example.com/');
  });

  it('preserves host, port, path, query, and hash', () => {
    expect(toHttpsUrl('http://192.168.1.5:5173/app#start')).toBe(
      'https://192.168.1.5:5173/app#start',
    );
  });

  it('preserves query string', () => {
    expect(toHttpsUrl('http://example.com/path?a=1&b=2')).toBe(
      'https://example.com/path?a=1&b=2',
    );
  });

  it('is idempotent on already-https URLs', () => {
    expect(toHttpsUrl('https://example.com/')).toBe('https://example.com/');
  });

  it('is idempotent on already-https URLs with port and path', () => {
    expect(toHttpsUrl('https://192.168.1.5:5173/app#start')).toBe(
      'https://192.168.1.5:5173/app#start',
    );
  });

  it('throws on non-http schemes (file://)', () => {
    expect(() => toHttpsUrl('file:///C:/path')).toThrowError(
      /non-http URL/i,
    );
  });

  it('throws on about:blank', () => {
    expect(() => toHttpsUrl('about:blank')).toThrowError(/non-http URL/i);
  });

  it('throws on data: URIs', () => {
    expect(() => toHttpsUrl('data:text/plain,hello')).toThrowError(
      /non-http URL/i,
    );
  });
});

describe('shouldBlock', () => {
  it('returns false when isSecure is true (HTTPS origin)', () => {
    expect(shouldBlock(true, 'example.com')).toBe(false);
  });

  it('returns false when isSecure is true even for non-localhost', () => {
    expect(shouldBlock(true, '192.168.1.5')).toBe(false);
  });

  it('returns true when insecure AND non-localhost hostname', () => {
    expect(shouldBlock(false, 'example.com')).toBe(true);
  });

  it('returns true when insecure AND LAN IP hostname', () => {
    expect(shouldBlock(false, '192.168.1.5')).toBe(true);
  });

  // localhost exemption — D-03 mandates localhost is NEVER blocked.
  it('returns false for "localhost" even when insecure', () => {
    expect(shouldBlock(false, 'localhost')).toBe(false);
  });

  it('returns false for "127.0.0.1" even when insecure', () => {
    expect(shouldBlock(false, '127.0.0.1')).toBe(false);
  });

  it('returns false for "[::1]" (IPv6 loopback) even when insecure', () => {
    expect(shouldBlock(false, '[::1]')).toBe(false);
  });

  it('does NOT exempt subdomains of localhost (e.g. localhost.example.com)', () => {
    // Only the exact hostname "localhost" is exempt, not strings containing it.
    expect(shouldBlock(false, 'localhost.example.com')).toBe(true);
  });

  it('does NOT exempt "localhost." with trailing dot', () => {
    // Strict equality — a trailing dot is a different hostname.
    expect(shouldBlock(false, 'localhost.')).toBe(true);
  });
});
