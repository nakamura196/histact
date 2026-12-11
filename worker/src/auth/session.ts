/**
 * Browser session: an encrypted cookie (AES-GCM, key derived with HKDF from
 * SESSION_SECRET). It holds the GakuNin RDM tokens, so it must be encrypted,
 * not only signed. No server-side session store is needed (the Worker stays
 * stateless, like next-auth's JWT sessions).
 *
 * The cookie is HttpOnly; the SPA asks GET /api/auth/session for the public
 * part (id, name, expiry, error). The RDM access token never reaches the page.
 */

export const SESSION_COOKIE = 'histact_session';
/** 8 hours (next-auth defaulted to 30 days, but the RDM access token inside lives about 1 hour unless refreshed). */
export const SESSION_MAX_AGE_S = 8 * 60 * 60;

export type { SessionData } from '@/lib/session-scope';
import type { SessionData } from '@/lib/session-scope';

const enc = new TextEncoder();
const dec = new TextDecoder();
const keyCache = new Map<string, Promise<CryptoKey>>();

function key(secret: string): Promise<CryptoKey> {
  let k = keyCache.get(secret);
  if (!k) {
    k = (async () => {
      const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
      return crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('histact'), info: enc.encode('histact-session-v1') },
        base,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
    })();
    keyCache.set(secret, k);
  }
  return k;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function seal(data: unknown, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(secret), enc.encode(JSON.stringify(data))));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64url(out);
}

export async function unseal<T>(value: string, secret: string): Promise<T | null> {
  try {
    const raw = fromB64url(value);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await key(secret), raw.slice(12));
    return JSON.parse(dec.decode(pt)) as T;
  } catch {
    return null;
  }
}

export async function readSession(cookieValue: string | undefined, secret: string): Promise<SessionData | null> {
  if (!cookieValue) return null;
  const s = await unseal<SessionData>(cookieValue, secret);
  if (!s || typeof s.id !== 'string' || typeof s.exp !== 'number' || s.exp < Date.now()) return null;
  return s;
}
