import { describe, expect, it } from 'vitest';
import { createECDH } from 'node:crypto';
// @ts-expect-error: مكتبة JS من غير types، بنستخدمها كمرجع مستقل للتأكد من التشفير
import ece from 'http_ece';
import { b64uDecode, b64uEncode, utf8 } from '../src/push/base64url';
import { encryptPayload, generateVapidKeys, isAllowedPushEndpoint, vapidJwt } from '../src/push/webpush';

// RFC 8291 — Appendix A
const V = {
  plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

const sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: V.uaPublic, auth: V.auth } };

describe('Web Push encryption (RFC 8291)', () => {
  it('matches the RFC 8291 test vector byte for byte', async () => {
    const out = await encryptPayload(sub, b64uDecode(V.plaintext), {
      asKeyPair: { publicRaw: b64uDecode(V.asPublic), privateRaw: b64uDecode(V.asPrivate) },
      salt: b64uDecode(V.salt),
    });
    expect(b64uEncode(out)).toBe(V.body);
  });

  it('is decryptable by an independent implementation (http_ece) with random keys', async () => {
    const ua = createECDH('prime256v1');
    ua.generateKeys();
    const auth = b64uEncode(globalThis.crypto.getRandomValues(new Uint8Array(16)));
    const s = { endpoint: sub.endpoint, keys: { p256dh: b64uEncode(ua.getPublicKey()), auth } };
    const msg = JSON.stringify({ title: 'تجربة', body: 'هالاند مشكوك فيه 75%' });
    const body = await encryptPayload(s, utf8(msg));
    const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ua, authSecret: auth });
    expect(plain.toString('utf8')).toBe(msg);
  });
});

describe('VAPID (RFC 8292)', () => {
  it('produces a valid ES256 JWT for the push service origin', async () => {
    const keys = await generateVapidKeys();
    const jwt = await vapidJwt('https://web.push.apple.com/xyz', 'https://fpl.flashoneg.com', keys.privateJwk, 1_800_000_000);
    const [h, c, s] = jwt.split('.') as [string, string, string];
    expect(JSON.parse(new TextDecoder().decode(b64uDecode(h)))).toEqual({ typ: 'JWT', alg: 'ES256' });
    const claims = JSON.parse(new TextDecoder().decode(b64uDecode(c)));
    expect(claims).toEqual({ aud: 'https://web.push.apple.com', exp: 1_800_000_000 + 12 * 3600, sub: 'https://fpl.flashoneg.com' });
    const pub = await crypto.subtle.importKey('raw', b64uDecode(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64uDecode(s), utf8(`${h}.${c}`));
    expect(ok).toBe(true);
    expect(b64uDecode(keys.publicKey).length).toBe(65);
  });
});

describe('push endpoint allowlist', () => {
  it('allows only known push services over https', () => {
    expect(isAllowedPushEndpoint('https://web.push.apple.com/QK')).toBe(true);
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/x')).toBe(true);
    expect(isAllowedPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=1')).toBe(true);
    expect(isAllowedPushEndpoint('https://evil.example.com/web.push.apple.com')).toBe(false);
    expect(isAllowedPushEndpoint('http://web.push.apple.com/x')).toBe(false);
    expect(isAllowedPushEndpoint('https://169.254.169.254/latest')).toBe(false);
  });
});
