// Web Push (RFC 8030/8291/8292) with WebCrypto only — no dependency.
// VAPID private key is a Worker secret (JWK JSON); never commit it.
const enc = new TextEncoder();
export const b64url = (bytes) => {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const unb64url = (text) => {
  const s = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s + '='.repeat((4 - s.length % 4) % 4);
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0));
};
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}
export function vapidConfigured(env) {
  try {
    const pub = unb64url(env?.VAPID_PUBLIC_KEY || '');
    const priv = JSON.parse(env?.VAPID_PRIVATE_KEY || '');
    const subject = String(env?.VAPID_SUBJECT || '').trim();
    return pub.length === 65 && pub[0] === 4 && priv?.kty === 'EC' && priv?.crv === 'P-256'
      && Boolean(priv.d && priv.x && priv.y)
      && (/^mailto:[^@\s]+@[^@\s]+$/.test(subject) || /^https:\/\//.test(subject));
  } catch { return false; }
}
export async function encryptPushPayload(subscription, payload) {
  const uaPublic = unb64url(subscription.keys.p256dh);
  const auth = unb64url(subscription.keys.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || auth.length !== 16) {
    throw new Error('Invalid push subscription keys');
  }
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: uaKey }, pair.privateKey, 256));
  const ikm = await hkdf(auth, secret,
    concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const plain = concat(enc.encode(JSON.stringify(payload)), new Uint8Array([2]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, tagLength: 128 }, aes, plain));
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}
async function vapidJwt(env, endpoint) {
  const header = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64url(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: String(env.VAPID_SUBJECT).trim(),
  })));
  const input = `${header}.${claims}`;
  const key = await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_PRIVATE_KEY),
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(input));
  return `${input}.${b64url(sig)}`;
}
export async function sendWebPush(env, subscription, payload, fetchImpl = fetch) {
  if (!vapidConfigured(env)) return { skipped: true };
  const body = await encryptPushPayload(subscription, payload);
  const jwt = await vapidJwt(env, subscription.endpoint);
  const res = await fetchImpl(subscription.endpoint, {
    method: 'POST',
    headers: {
      authorization: `vapid t=${jwt}, k=${String(env.VAPID_PUBLIC_KEY).trim()}`,
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '86400', urgency: 'normal',
      ...(payload.tag ? { topic: String(payload.tag).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) } : {}),
    },
    body,
  });
  return { status: res.status, gone: res.status === 404 || res.status === 410 };
}
