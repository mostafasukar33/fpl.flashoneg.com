/**
 * قوة الفرق: Poisson على الأهداف والـ xG.
 *   الأهداف المتوقعة للفريق i قدام j = exp(mu + home·[i في أرضه] + att_i − def_j)
 * الهدف اللي بنتعلم منه خليط: xgWeight × xG + (1 − xgWeight) × الأهداف الحقيقية،
 * وكل ماتش ليه وزن بيقل مع الوقت (half-life بالجولات)، وفيه prior بيشد الفرق ناحية strength_overall.
 */
import type { TeamMatch } from './data';
import { PARAMS } from './params';

export interface TeamStrength {
  mu: number;
  home: number;
  att: Record<number, number>;
  def: Record<number, number>;
  /** آخر جولة اتعلم منها */
  upTo: number;
}

export interface FitOptions {
  /** الجولة اللي بنتوقعها (الماتشات من جولات قبلها بس) */
  forGw: number;
  halfLife?: number;
  xgWeight?: number;
  /** قوة الـ prior (بعدد الماتشات تقريبًا) */
  priorWeight?: number;
  prior?: Record<number, { att: number; def: number }>;
  iterations?: number;
}

export const FIT_DEFAULTS = { ...PARAMS.fit, iterations: 60 };

/** prior من strength_overall_home/away (مقياس من 1 لـ 5 تقريبًا): الفريق الأقوى هجومه أعلى ودفاعه أحسن */
export function priorFromBootstrap(teams: { id: number; strength_overall_home?: number | null; strength_overall_away?: number | null }[]) {
  const vals = teams.map((t) => ((t.strength_overall_home ?? 3) + (t.strength_overall_away ?? 3)) / 2);
  const mean = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
  const out: Record<number, { att: number; def: number }> = {};
  teams.forEach((t, i) => {
    const z = vals[i]! - mean;
    out[t.id] = { att: 0.1 * z, def: 0.1 * z };
  });
  return out;
}

export function fitTeamStrength(matches: TeamMatch[], teamIds: number[], opts: FitOptions): TeamStrength {
  const o = { ...FIT_DEFAULTS, ...opts };
  const data = matches.filter((m) => m.gw < o.forGw);
  const upTo = data.reduce((a, m) => Math.max(a, m.gw), 0);
  const w = data.map((m) => Math.pow(0.5, (o.forGw - 1 - m.gw) / o.halfLife));
  const y = data.map((m) => o.xgWeight * m.xgf + (1 - o.xgWeight) * m.gf);
  const att: Record<number, number> = {};
  const def: Record<number, number> = {};
  const prior = o.prior ?? {};
  for (const t of teamIds) {
    att[t] = prior[t]?.att ?? 0;
    def[t] = prior[t]?.def ?? 0;
  }
  const totW = w.reduce((a, b) => a + b, 0) || 1;
  const meanY = y.reduce((a, b, i) => a + b * w[i]!, 0) / totW || 1.35;
  let mu = Math.log(meanY);
  let home = 0.15;
  const pw = o.priorWeight;
  const lam = (i: number) => {
    const m = data[i]!;
    return Math.exp(mu + (m.home ? home : 0) + att[m.team]! - def[m.opp]!);
  };
  for (let it = 0; it < o.iterations; it++) {
    // خطوات نيوتن على بلوكات (الهجوم، بعدين الدفاع، بعدين المستوى العام وميزة الأرض)، وكل بلوك بيعيد حساب λ
    for (const block of ['att', 'def', 'mu'] as const) {
      const g: Record<number, number> = {};
      const h: Record<number, number> = {};
      let gMu = 0, hMu = 0, gH = 0, hH = 0;
      for (let i = 0; i < data.length; i++) {
        const m = data[i]!;
        const l = lam(i);
        const r = w[i]! * (y[i]! - l);
        const hh = w[i]! * l;
        if (block === 'att') {
          g[m.team] = (g[m.team] ?? 0) + r;
          h[m.team] = (h[m.team] ?? 0) + hh;
        } else if (block === 'def') {
          g[m.opp] = (g[m.opp] ?? 0) - r;
          h[m.opp] = (h[m.opp] ?? 0) + hh;
        } else {
          gMu += r;
          hMu += hh;
          if (m.home) {
            gH += r;
            hH += hh;
          }
        }
      }
      if (block === 'mu') {
        if (hMu > 0) mu += clampStep(gMu / hMu);
        if (hH > 0) home += clampStep((gH - 2 * (home - 0.15)) / (hH + 2));
        continue;
      }
      const v = block === 'att' ? att : def;
      for (const t of teamIds) {
        const p0 = block === 'att' ? prior[t]?.att ?? 0 : prior[t]?.def ?? 0;
        v[t] = v[t]! + clampStep(((g[t] ?? 0) - pw * (v[t]! - p0)) / ((h[t] ?? 0) + pw));
      }
    }
    // نخلي متوسط الهجوم والدفاع صفر (mu بياخد المستوى العام)
    const mA = teamIds.reduce((a, t) => a + att[t]!, 0) / teamIds.length;
    const mD = teamIds.reduce((a, t) => a + def[t]!, 0) / teamIds.length;
    for (const t of teamIds) {
      att[t] = att[t]! - mA;
      def[t] = def[t]! - mD;
    }
    mu += mA - mD;
  }
  return { mu, home, att, def, upTo };
}

const clampStep = (x: number) => (x > 0.5 ? 0.5 : x < -0.5 ? -0.5 : x);

/** الأهداف المتوقعة لكل فريق في ماتش */
export function matchRates(s: TeamStrength, home: number, away: number): { home: number; away: number } {
  return {
    home: Math.exp(s.mu + s.home + (s.att[home] ?? 0) - (s.def[away] ?? 0)),
    away: Math.exp(s.mu + (s.att[away] ?? 0) - (s.def[home] ?? 0)),
  };
}

/** الأهداف المتوقعة للفريق في ماتش "عادي" (نص أرض، قدام دفاع متوسط): مرجع لتظبيط أرقام اللاعب على قوة الخصم */
export function baseRates(s: TeamStrength, team: number): { for: number; against: number } {
  return {
    for: Math.exp(s.mu + s.home / 2 + (s.att[team] ?? 0)),
    against: Math.exp(s.mu + s.home / 2 - (s.def[team] ?? 0)),
  };
}
