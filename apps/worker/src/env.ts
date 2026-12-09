export interface Env {
  FPL_KV: KVNamespace;
  BRAIN: DurableObjectNamespace<import('./brain').Brain>;
  ASSETS: Fetcher;
  /** VAPID: المفتاح العام raw base64url (مش سر، بيروح للمتصفح) */
  VAPID_PUBLIC_KEY: string;
  /** VAPID: المفتاح الخاص JWK كـ JSON (secret) */
  VAPID_PRIVATE_JWK: string;
  /** مفتاح endpoints الأدمن (secret) */
  ADMIN_KEY: string;
}

export const VAPID_SUBJECT = 'https://fpl.flashoneg.com';
export const ALLOWED_ORIGINS = ['https://fpl.flashoneg.com', 'https://fpl-pro.mostafasukar33.workers.dev'];
