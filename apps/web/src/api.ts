import { idbGet, idbSet } from './idb';

const TOKEN = 'fpl.token';
const TEAM = 'fpl.teamId';

export const getToken = () => localStorage.getItem(TOKEN);
export function setToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN, t);
  else localStorage.removeItem(TOKEN);
  void idbSet('kv', 'token', t ?? undefined);
}
export const getSavedTeam = () => Number(localStorage.getItem(TEAM)) || null;
export function saveTeam(id: number | null) {
  if (id) {
    localStorage.setItem(TEAM, String(id));
    // نسخة في كوكي كمان: أحيانًا iOS بينقلها للأبلكيشن لما يتنزّل على الشاشة الرئيسية
    document.cookie = `fpl_team=${id}; path=/; max-age=31536000; samesite=lax; secure`;
  } else localStorage.removeItem(TEAM);
}
export function teamFromCookie(): number | null {
  const m = document.cookie.match(/(?:^|; )fpl_team=(\d+)/);
  return m ? Number(m[1]) : null;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: any,
  ) {
    super(body?.error ?? `HTTP ${status}`);
  }
}

/**
 * FPL نفسها بترجّع أسامي فرق فيها حرف بايظ (� مكان إيموجي أو حرف مش مدعوم)، زي 'JUVENTUS �'.
 * بنشيله من الرد كله قبل ما يتعرض (D61). الحرف ده مالوش أي معنى في أي حتة تانية.
 */
export const cleanText = (t: string) => t.replace(/ *(?:\uFFFD|\\ufffd)+/gi, '');

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const t = getToken();
  if (t) headers.authorization = `Bearer ${t}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res
    .text()
    .then((t) => JSON.parse(cleanText(t)))
    .catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export interface Cached<T> {
  data: T;
  at: number;
  offline: boolean;
}

/** GET من الشبكة، ولو فشل يرجّع آخر نسخة محفوظة في IndexedDB ومعاها وقتها */
export async function cachedGet<T>(path: string): Promise<Cached<T>> {
  const key = `${getToken()?.slice(0, 8) ?? 'anon'}:${path}`;
  try {
    const data = await api<T>('GET', path);
    const at = Date.now();
    void idbSet('cache', key, { data, at });
    return { data, at, offline: false };
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) throw e;
    const hit = await idbGet<{ data: T; at: number }>('cache', key);
    if (hit) return { ...hit, offline: true };
    throw e;
  }
}

export async function peekCache<T>(path: string): Promise<{ data: T; at: number } | undefined> {
  return idbGet('cache', `${getToken()?.slice(0, 8) ?? 'anon'}:${path}`);
}
