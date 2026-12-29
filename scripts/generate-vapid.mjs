#!/usr/bin/env node
// Generate one VAPID key pair for SabkaSplit Web Push.
// Run once, then store the three values as Worker secrets (dashboard or
// secure entry). Never commit the private key or paste it in chat.
//   VAPID_PUBLIC_KEY   (also sent to browsers; not secret by itself)
//   VAPID_PRIVATE_KEY  (JWK JSON — SECRET)
//   VAPID_SUBJECT      (mailto:you@example.com or https://your-site)
const pair = await crypto.subtle.generateKey(
  { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
console.log('VAPID_PUBLIC_KEY=' + b64url(raw));
console.log('VAPID_PRIVATE_KEY=' + JSON.stringify({
  kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d,
}));
console.log('VAPID_SUBJECT=mailto:REPLACE_WITH_SUPPORT_EMAIL');
console.error('\nStore all three as Worker secrets. Rotating keys later means every phone must subscribe again.');
