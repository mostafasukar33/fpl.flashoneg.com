/**
 * أسعار المراهنات المجانية (football-data.co.uk) ← الأهداف المتوقعة لكل فريق في الماتش (D31).
 *
 * 1. الأسعار بتتحول لاحتمالات، وهامش الشركة بيتشال (كل احتمال ÷ مجموع الاحتمالات).
 * 2. بندوّر على أهداف متوقعة للفريقين (Poisson) تطلّع نفس احتمالات الفوز والخسارة وأكتر من 2.5 جول.
 * 3. بتتدمج مع موديلنا بوزن من التدريب (`params.market.weight`)، في `fixtureContext`.
 */
import { parseCsv } from './history';
import type { Fixture } from './data';

export interface MarketOdds {
  /** YYYY-MM-DD */
  date: string;
  home: string;
  away: string;
  /** أسعار الفوز والتعادل والخسارة (decimal) */
  h: number;
  d: number;
  a: number;
  /** أكتر وأقل من 2.5 جول (لو موجودين) */
  over?: number;
  under?: number;
}

/** الأهداف المتوقعة [صاحب الأرض، الضيف] لكل ماتش (بالـ id بتاع FPL) */
export type MarketMap = Record<number, [number, number]>;

const num = (s: string | undefined) => {
  const x = Number(s);
  return Number.isFinite(x) && x > 1 ? x : undefined;
};

/** أول عمود فيه رقم من الأعمدة دي (متوسط السوق الأول، وبعدين شركات معروفة) */
function first(r: Record<string, string>, cols: string[]): number | undefined {
  for (const c of cols) {
    const v = num(r[c]);
    if (v) return v;
  }
  return undefined;
}

/** ملف CSV من football-data.co.uk (موسم كامل أو fixtures.csv). بياخد الدوري الإنجليزي (E0) بس. */
export function parseOddsCsv(text: string): MarketOdds[] {
  const out: MarketOdds[] = [];
  for (const r0 of parseCsv(text.replace(/^﻿/, ''))) {
    const r: Record<string, string> = {};
    for (const [k, v] of Object.entries(r0)) r[k.replace(/^﻿/, '').trim()] = v;
    if (r.Div !== 'E0') continue;
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(r.Date ?? '');
    if (!m) continue;
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    // الأسعار قبل الماتش (بتتجمع الجمعة الضهر للويك إند، والتلات للماتشات اللي في نص الأسبوع)، مش أسعار القفلة
    const h = first(r, ['AvgH', 'BbAvH', 'PSH', 'B365H']);
    const d = first(r, ['AvgD', 'BbAvD', 'PSD', 'B365D']);
    const a = first(r, ['AvgA', 'BbAvA', 'PSA', 'B365A']);
    if (!h || !d || !a) continue;
    out.push({
      date: `${y}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`,
      home: r.HomeTeam ?? '',
      away: r.AwayTeam ?? '',
      h, d, a,
      over: first(r, ['Avg>2.5', 'BbAv>2.5', 'P>2.5', 'B365>2.5']),
      under: first(r, ['Avg<2.5', 'BbAv<2.5', 'P<2.5', 'B365<2.5']),
    });
  }
  return out;
}

/** أسماء الفرق في football-data غير FPL في كام فريق */
const ALIAS: Record<string, string> = {
  'man united': 'man utd',
  'manchester united': 'man utd',
  'manchester city': 'man city',
  tottenham: 'spurs',
  'sheffield united': 'sheffield utd',
  "nottingham forest": "nott'm forest",
  'newcastle united': 'newcastle',
  'west ham united': 'west ham',
  wolverhampton: 'wolves',
  'brighton and hove albion': 'brighton',
  'leeds united': 'leeds',
  'leicester city': 'leicester',
  'ipswich town': 'ipswich',
  'luton town': 'luton',
  'coventry city': 'coventry',
  'hull city': 'hull',
};
export function normTeam(name: string): string {
  const n = name.toLowerCase().replace(/\s+/g, ' ').trim();
  return ALIAS[n] ?? n;
}

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];
const MAXG = 11;
function pois(l: number): number[] {
  const e = Math.exp(-l);
  const p: number[] = [];
  let lk = 1;
  for (let k = 0; k <= MAXG; k++) {
    p.push((e * lk) / FACT[k]!);
    lk *= l;
  }
  return p;
}

/** احتمالات الفوز والخسارة وأكتر من 2.5 من أهداف متوقعة للفريقين */
export function outcomeProbs(lh: number, la: number): { h: number; a: number; over: number } {
  const ph = pois(lh);
  const pa = pois(la);
  let h = 0;
  let a = 0;
  let under = 0;
  for (let i = 0; i <= MAXG; i++)
    for (let j = 0; j <= MAXG; j++) {
      const p = ph[i]! * pa[j]!;
      if (i > j) h += p;
      else if (j > i) a += p;
      if (i + j <= 2) under += p;
    }
  return { h, a, over: 1 - under };
}

/**
 * الأهداف المتوقعة للفريقين من الأسعار. بنشيل الهامش، وبعدين Gauss-Newton على log(الأهداف)
 * عشان احتمالات Poisson تطابق احتمالات السوق (الفوز، والخسارة، وأكتر من 2.5 لو موجودة).
 */
export function goalsFromOdds(o: Pick<MarketOdds, 'h' | 'd' | 'a' | 'over' | 'under'>): [number, number] {
  const s = 1 / o.h + 1 / o.d + 1 / o.a;
  const target = [1 / o.h / s, 1 / o.a / s];
  if (o.over && o.under) target.push(1 / o.over / (1 / o.over + 1 / o.under));
  const f = (x: number[]) => {
    const p = outcomeProbs(Math.exp(x[0]!), Math.exp(x[1]!));
    return [p.h, p.a, p.over].slice(0, target.length).map((v, i) => v - target[i]!);
  };
  let x = [Math.log(1.4), Math.log(1.1)];
  for (let it = 0; it < 30; it++) {
    const r = f(x);
    const eps = 1e-4;
    const J = [0, 1].map((k) => {
      const y = [...x];
      y[k]! += eps;
      return f(y).map((v, i) => (v - r[i]!) / eps);
    });
    // (JᵀJ) δ = −Jᵀr
    const a11 = J[0]!.reduce((s2, v) => s2 + v * v, 0) + 1e-9;
    const a22 = J[1]!.reduce((s2, v) => s2 + v * v, 0) + 1e-9;
    const a12 = J[0]!.reduce((s2, v, i) => s2 + v * J[1]![i]!, 0);
    const b1 = -J[0]!.reduce((s2, v, i) => s2 + v * r[i]!, 0);
    const b2 = -J[1]!.reduce((s2, v, i) => s2 + v * r[i]!, 0);
    const det = a11 * a22 - a12 * a12;
    if (Math.abs(det) < 1e-14) break;
    const d0 = (b1 * a22 - b2 * a12) / det;
    const d1 = (a11 * b2 - a12 * b1) / det;
    x = [x[0]! + Math.max(-0.5, Math.min(0.5, d0)), x[1]! + Math.max(-0.5, Math.min(0.5, d1))];
    if (Math.abs(d0) + Math.abs(d1) < 1e-7) break;
  }
  return [Math.exp(x[0]!), Math.exp(x[1]!)];
}

/**
 * يربط الأسعار بماتشات FPL: نفس الفريقين (بالأسماء) ونفس اليوم أو يوم قبله أو بعده.
 * teamName: اسم كل فريق في FPL بالـ id.
 */
export function marketByFixture(rows: MarketOdds[], fixtures: Fixture[], teamName: Record<number, string>): MarketMap {
  const byPair = new Map<string, MarketOdds[]>();
  for (const r of rows) {
    const k = `${normTeam(r.home)}|${normTeam(r.away)}`;
    (byPair.get(k) ?? byPair.set(k, []).get(k)!).push(r);
  }
  const out: MarketMap = {};
  for (const f of fixtures) {
    const hn = teamName[f.home];
    const an = teamName[f.away];
    if (!hn || !an || !f.kickoff) continue;
    const cands = byPair.get(`${normTeam(hn)}|${normTeam(an)}`);
    if (!cands) continue;
    const t = Date.parse(f.kickoff.slice(0, 10));
    const r = cands.find((c) => Math.abs(Date.parse(c.date) - t) <= 86400000 * 1.5);
    if (r) out[f.id] = goalsFromOdds(r);
  }
  return out;
}
