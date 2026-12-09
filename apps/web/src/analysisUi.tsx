/**
 * أدوات مشتركة لصفحات التحليل (المرحلة 4): صف اللاعب من /api/model، وألوان الصعوبة، وقايمة المقارنة.
 */
import type { PlayerRow } from '@fpl/core';

export const POS_AR: Record<number, string> = { 1: 'حارس', 2: 'دفاع', 3: 'وسط', 4: 'هجوم' };
export const POS_EN: Record<number, string> = { 1: 'GK', 2: 'DEF', 3: 'MID', 4: 'FWD' };

/** PlayerRow: [id, web_name, team, type, now_cost, status, chance, news, selected%, ep_next, form, total_points] */
export const row = {
  id: (r: PlayerRow) => r[0],
  name: (r: PlayerRow) => r[1],
  team: (r: PlayerRow) => r[2],
  type: (r: PlayerRow) => r[3],
  price: (r: PlayerRow) => r[4],
  status: (r: PlayerRow) => r[5] as string,
  chance: (r: PlayerRow) => r[6] as number | null,
  news: (r: PlayerRow) => r[7] as string,
  owned: (r: PlayerRow) => Number(r[8]) || 0,
  epNext: (r: PlayerRow) => Number(r[9]) || 0,
  form: (r: PlayerRow) => Number(r[10]) || 0,
  points: (r: PlayerRow) => Number(r[11]) || 0,
};

export const price = (p: number) => (p / 10).toFixed(1);
export const sum = (xs: number[] | undefined, n = 99) => (xs ?? []).slice(0, n).reduce((a, b) => a + b, 0);
export const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

/** خمس درجات (1 سهل جدًا ← 5 صعب جدًا) بالـ quantiles على كل الخانات، عشان الألوان تفرق في أي وقت من الموسم */
export function quintiles(values: number[]): number[] {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return [0, 0, 0, 0];
  return [0.2, 0.4, 0.6, 0.8].map((q) => v[Math.min(v.length - 1, Math.floor(q * v.length))]!);
}

/** القيمة الأعلى = أسهل (أهداف لك أو كلين شيت) */
export function level(x: number, q: number[]): 1 | 2 | 3 | 4 | 5 {
  if (x >= q[3]!) return 1;
  if (x >= q[2]!) return 2;
  if (x >= q[1]!) return 3;
  if (x >= q[0]!) return 4;
  return 5;
}

export const LEVEL_BG: Record<number, string> = {
  1: 'rgba(52,211,153,.55)',
  2: 'rgba(52,211,153,.25)',
  3: 'rgba(139,152,165,.14)',
  4: 'rgba(248,113,113,.28)',
  5: 'rgba(248,113,113,.55)',
};

const CMP_KEY = 'fpl.compare';
export function getCompare(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(CMP_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => Number.isInteger(x)).slice(0, 3) : [];
  } catch {
    return [];
  }
}
export function setCompare(ids: number[]) {
  localStorage.setItem(CMP_KEY, JSON.stringify(ids.slice(0, 3)));
}
/** يضيف أو يشيل لاعب من المقارنة (3 بالكتير، الأقدم بيطلع) */
export function toggleCompare(id: number): number[] {
  const cur = getCompare();
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-3);
  setCompare(next);
  return next;
}

/** المتاح: a، والمشكوك فيه d، والباقي غايب */
export const STATUS_DOT: Record<string, string> = { a: '', d: '🟡', i: '🔴', s: '🟥', u: '⚫', n: '⚫' };
