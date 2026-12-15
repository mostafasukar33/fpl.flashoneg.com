/**
 * Monte Carlo لجولة واحدة: بنعيد الماتش آلاف المرات (دقايق وأهداف وأسيستات وأهداف عليه وسيفز وDC وكروت وبونص)
 * عشان نطلع احتمال الجولة الكبيرة (10 نقط أو أكتر)، وده اللي بيفرّق الكابتن "الآمن" من "الجريء".
 */
import type { Position } from '../scoring/points';
import type { FixturePrediction, ScoringPts } from './predict';
import { PARAMS } from './params';

/** مولد أرقام عشوائية ثابت (mulberry32) عشان النتايج تتكرر في الاختبارات */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function poisson(lam: number, r: () => number): number {
  if (lam <= 0) return 0;
  const L = Math.exp(-lam);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= r();
  } while (p > L && k < 30);
  return k - 1;
}

export interface SimResult {
  mean: number;
  pHaul: number;
  p10: number;
  p90: number;
  /** المدى الصادق (حوالي 80% من المرات النقط الحقيقية بتقع جواه): نسبه متضبطة على المواسم اللي فاتت */
  lo: number;
  hi: number;
}

export function simulate(
  preds: FixturePrediction[], pos: Position, pts: ScoringPts, n = 2000, seed = 1, haul = 10,
  q: { lo: number; hi: number } = PARAMS.range ?? { lo: 0.1, hi: 0.9 },
  sample?: (index: number, points: number, played: boolean, goals: number, assists: number) => void,
): SimResult {
  const r = rng(seed);
  const out = new Float64Array(n);
  for (let s = 0; s < n; s++) {
    let total = 0, goals = 0, assists = 0, played = false;
    for (const f of preds) {
      const u = r();
      const m = u < f.p60 ? 90 : u < f.pPlay ? 30 : 0;
      if (!m) continue;
      const scale = f.mins > 0 ? m / f.mins : 0;
      const g = poisson(f.xg * scale, r);
      const a = poisson(f.xa * scale, r);
      goals += g; assists += a; played = true;
      const conceded = poisson((f.lamAgainst * m) / 90, r);
      const cs = m >= 60 && conceded === 0 ? 1 : 0;
      let p = m >= 60 ? pts.long : pts.short;
      p += g * pts.goal[pos] + a * pts.assist + cs * pts.cs[pos];
      p += Math.floor(conceded / 2) * pts.gc2[pos];
      if (pos === 'GKP') p += Math.floor(poisson(f.saves * scale, r) / 3) * pts.save3;
      if (m >= 60 && f.p60 > 0 && r() < Math.min(1, f.dcProb / f.p60)) p += pts.dc[pos];
      if (r() < 0.12 * (m / 90)) p += pts.yc;
      // البونص تقريبي: الهدفين = 3، الهدف غالبًا 2 أو 3، الأسيست أو الكلين شيت للدفاع ساعات 1
      if (g >= 2) p += 3;
      else if (g === 1) p += r() < 0.5 ? 3 : 2;
      else if (a >= 1) p += r() < 0.5 ? 1 : 0;
      else if (cs && (pos === 'GKP' || pos === 'DEF')) p += r() < 0.3 ? 1 : 0;
      total += p;
    }
    out[s] = total;
    sample?.(s,total,played,goals,assists);
  }
  const sorted = Array.from(out).sort((x, y) => x - y);
  const mean = sorted.reduce((x, y) => x + y, 0) / n;
  return {
    mean,
    pHaul: sorted.filter((x) => x >= haul).length / n,
    p10: sorted[Math.floor(n * 0.1)]!,
    p90: sorted[Math.floor(n * 0.9)]!,
    lo: sorted[Math.min(n - 1, Math.floor(n * q.lo))]!,
    hi: sorted[Math.min(n - 1, Math.floor(n * q.hi))]!,
  };
}

/**
 * وصف المدى بكلام بسيط: "مضمون" لو ضيق وأوله مش صفر، و"مقامرة" لو واسع وسقفه عالي، وغير كده مفيش وصف.
 */
export function rangeLabel(lo: number, hi: number): 'safe' | 'gamble' | null {
  if (hi - lo <= 4 && lo >= 2) return 'safe';
  if (hi >= 10 && hi - lo >= 7) return 'gamble';
  return null;
}
