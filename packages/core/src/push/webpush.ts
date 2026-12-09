/**
 * Web Push بالـ WebCrypto بس (شغال في Cloudflare Workers وNode 22 والمتصفح).
 * - تشفير الرسالة: RFC 8291 (aes128gcm) + RFC 8188.
 * - توقيع VAPID: RFC 8292 (JWT ES256).
 */
import { b64uDecode, b64uEncode, concat, utf8, type Bytes } from './base64url';

export interface PushSubscriptionJSON {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface VapidKeys {
  /** المفتاح العام raw (65 بايت) base64url — ده اللي بيروح للمتصفح كـ applicationServerKey */
  publicKey: string;
  /** المفتاح الخاص JWK (d,x,y) كـ JSON — ده secret */
  privateJwk: JsonWebKey;
}

/** الهوستات المسموح نبعت لها push بس (حماية من استغلال السيرفر يبعت لأي حتة) */
export const PUSH_HOST_ALLOWLIST = [
  /^web\.push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/,
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && PUSH_HOST_ALLOWLIST.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

const subtle = () => crypto.subtle;

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await subtle().importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

function jwkFromRaw(publicRaw: Uint8Array, d?: Uint8Array): JsonWebKey {
  if (publicRaw.length !== 65 || publicRaw[0] !== 4) throw new Error('invalid P-256 public key');
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    x: b64uEncode(publicRaw.slice(1, 33)),
    y: b64uEncode(publicRaw.slice(33, 65)),
    ext: true,
  };
  if (d) jwk.d = b64uEncode(d);
  return jwk;
}

export interface EncryptOptions {
  /** للاختبارات بس: مفتاح السيرفر المؤقت ثابت بدل العشوائي */
  asKeyPair?: { publicRaw: Uint8Array; privateRaw: Uint8Array };
  /** للاختبارات بس: salt ثابت */
  salt?: Uint8Array;
  /** حجم الـ record (افتراضي 4096) */
  recordSize?: number;
}

/** يشفّر payload لاشتراك واحد ويرجّع الـ body الجاهز (aes128gcm) */
export async function encryptPayload(
  sub: PushSubscriptionJSON,
  plaintext: Uint8Array,
  opts: EncryptOptions = {},
): Promise<Bytes> {
  const uaPublic = b64uDecode(sub.keys.p256dh);
  const authSecret = b64uDecode(sub.keys.auth);
  const rs = opts.recordSize ?? 4096;
  if (plaintext.length + 1 + 16 > rs) throw new Error('payload too large for one record');

  // 1) مفتاح السيرفر المؤقت (ECDH)
  let asPrivate: CryptoKey;
  let asPublicRaw: Bytes;
  if (opts.asKeyPair) {
    asPublicRaw = new Uint8Array(opts.asKeyPair.publicRaw);
    asPrivate = await subtle().importKey(
      'jwk',
      jwkFromRaw(asPublicRaw, opts.asKeyPair.privateRaw),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    );
  } else {
    const kp = (await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    asPrivate = kp.privateKey;
    asPublicRaw = new Uint8Array((await subtle().exportKey('raw', kp.publicKey)) as ArrayBuffer);
  }

  // 2) السر المشترك
  const uaKey = await subtle().importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: uaKey } as Parameters<SubtleCrypto['deriveBits']>[0], asPrivate, 256));

  // 3) IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info\0" || ua_public || as_public)
  const keyInfo = concat(utf8('WebPush: info\0'), uaPublic, asPublicRaw);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);

  // 4) CEK و NONCE
  const salt: Bytes = opts.salt ? new Uint8Array(opts.salt) : crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12);

  // 5) تشفير record واحد: plaintext || 0x02 (آخر record)
  const padded = concat(plaintext, new Uint8Array([2]));
  const aesKey = await subtle().importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, padded));

  // 6) header: salt(16) || rs(4) || idlen(1) || keyid(as_public)
  const header = new Uint8Array(16 + 4 + 1);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, rs, false);
  header[20] = asPublicRaw.length;
  return concat(header, asPublicRaw, ciphertext);
}

/** توليد مفاتيح VAPID جديدة (مرة واحدة بس، وبعدها تتحفظ secret) */
export async function generateVapidKeys(): Promise<VapidKeys> {
  const kp = (await subtle().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const publicRaw = new Uint8Array((await subtle().exportKey('raw', kp.publicKey)) as ArrayBuffer);
  const privateJwk = (await subtle().exportKey('jwk', kp.privateKey)) as JsonWebKey;
  return { publicKey: b64uEncode(publicRaw), privateJwk };
}

/** JWT الخاص بـ VAPID (ES256). صلاحيته 12 ساعة افتراضياً (الحد الأقصى 24) */
export async function vapidJwt(
  endpoint: string,
  subject: string,
  privateJwk: JsonWebKey,
  nowSec = Math.floor(Date.now() / 1000),
  ttlSec = 12 * 3600,
): Promise<string> {
  const aud = new URL(endpoint).origin;
  const header = b64uEncode(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64uEncode(utf8(JSON.stringify({ aud, exp: nowSec + ttlSec, sub: subject })));
  const unsigned = `${header}.${claims}`;
  const key = await subtle().importKey('jwk', { ...privateJwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  // WebCrypto بيرجّع التوقيع raw r||s (64 بايت) وده المطلوب في JWS ES256
  const sig = await subtle().sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(unsigned));
  return `${unsigned}.${b64uEncode(sig)}`;
}

export interface PushRequestOptions {
  ttl?: number;
  urgency?: 'very-low' | 'low' | 'normal' | 'high';
  topic?: string;
}

/** يبني الطلب الجاهز للإرسال (من غير ما يبعته) */
export async function buildPushRequest(
  sub: PushSubscriptionJSON,
  payload: unknown,
  vapid: VapidKeys,
  subject: string,
  opts: PushRequestOptions = {},
): Promise<Request> {
  if (!isAllowedPushEndpoint(sub.endpoint)) throw new Error('push endpoint host not allowed');
  const body = await encryptPayload(sub, utf8(JSON.stringify(payload)));
  if (body.length > 4096) throw new Error('push payload over 4KB');
  const jwt = await vapidJwt(sub.endpoint, subject, vapid.privateJwk);
  const headers: Record<string, string> = {
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(opts.ttl ?? 24 * 3600),
    Urgency: opts.urgency ?? 'normal',
    Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
  };
  if (opts.topic) headers.Topic = opts.topic;
  return new Request(sub.endpoint, { method: 'POST', headers, body });
}

export type PushResult = { ok: true; status: number } | { ok: false; status: number; gone: boolean; detail: string };

/** يبعت الإشعار. gone=true يعني الاشتراك مات (404/410) ولازم يتمسح */
export async function sendPush(
  sub: PushSubscriptionJSON,
  payload: unknown,
  vapid: VapidKeys,
  subject: string,
  opts: PushRequestOptions = {},
): Promise<PushResult> {
  const req = await buildPushRequest(sub, payload, vapid, subject, opts);
  const res = await fetch(req);
  if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status };
  const detail = (await res.text()).slice(0, 300);
  return { ok: false, status: res.status, gone: res.status === 404 || res.status === 410, detail };
}
