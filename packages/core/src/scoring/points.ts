/**
 * محرك النقاط: بيحسب نقط أي لاعب من الإحصائيات بقواعد game_config.scoring بالظبط.
 * - مفيش أرقام ثابتة في الكود غير عتبات الـ DC (مش موجودة في الـ API) ودول في DEFAULT_DC_THRESHOLDS.
 * - events[].overrides.scoring بيتطبق فوق القواعد العادية لو موجود.
 * - الجولة الدبل: النقط بتتحسب لكل ماتش لوحده (الدقايق والكلين شيت والـ DC والأهداف المتقبلة) وبعدين تتجمع.
 */

export type Position = 'GKP' | 'DEF' | 'MID' | 'FWD';
export const POSITION_BY_TYPE: Record<number, Position> = { 1: 'GKP', 2: 'DEF', 3: 'MID', 4: 'FWD' };

/** قيمة في game_config.scoring: رقم ثابت أو رقم لكل مركز */
export type ScoreValue = number | Partial<Record<Position, number>>;
export type ScoringConfig = Record<string, ScoreValue>;

/** عتبة الـ DC لكل مركز (DEF: CBIT ≥ 10، الوسط والهجوم: CBIRT ≥ 12، الحارس مالوش) — اتأكدت من بيانات الجولات 1 لـ 14 */
export const DEFAULT_DC_THRESHOLDS: Partial<Record<Position, number>> = { DEF: 10, MID: 12, FWD: 12 };

export interface StatLine {
  minutes: number;
  goals_scored?: number;
  assists?: number;
  clean_sheets?: number;
  goals_conceded?: number;
  own_goals?: number;
  penalties_saved?: number;
  penalties_missed?: number;
  yellow_cards?: number;
  red_cards?: number;
  saves?: number;
  bonus?: number;
  defensive_contribution?: number;
}

export interface PointsBreakdownItem {
  identifier: string;
  value: number;
  points: number;
}

export interface ScoringRules {
  scoring: ScoringConfig;
  dcThresholds?: Partial<Record<Position, number>>;
}

function valueFor(cfg: ScoringConfig, key: string, pos: Position): number {
  const v = cfg[key];
  if (v === undefined || v === null) return 0;
  if (typeof v === 'number') return v;
  return v[pos] ?? 0;
}

/** يدمج overrides الجولة فوق القواعد (نفس شكل game_config.scoring) */
export function mergeScoring(base: ScoringConfig, override?: ScoringConfig | null): ScoringConfig {
  if (!override) return base;
  const out: ScoringConfig = { ...base };
  for (const [k, v] of Object.entries(override)) {
    const b = base[k];
    out[k] = typeof v === 'object' && v && typeof b === 'object' && b ? { ...b, ...v } : v;
  }
  return out;
}

/** نقط ماتش واحد (stat line واحد) مع التفصيل */
export function scoreStatLine(line: StatLine, pos: Position, rules: ScoringRules): { total: number; breakdown: PointsBreakdownItem[] } {
  const cfg = rules.scoring;
  const thresholds = rules.dcThresholds ?? DEFAULT_DC_THRESHOLDS;
  const items: PointsBreakdownItem[] = [];
  const push = (identifier: string, value: number, points: number) => {
    if (value !== 0 && points !== 0) items.push({ identifier, value, points });
  };
  const m = line.minutes ?? 0;
  if (m > 0) push('minutes', m, m >= 60 ? valueFor(cfg, 'long_play', pos) : valueFor(cfg, 'short_play', pos));

  const linear: (keyof StatLine)[] = [
    'goals_scored', 'assists', 'clean_sheets', 'own_goals', 'penalties_saved', 'penalties_missed', 'yellow_cards', 'red_cards', 'bonus',
  ];
  for (const k of linear) {
    const v = (line[k] as number | undefined) ?? 0;
    push(k, v, v * valueFor(cfg, k, pos));
  }
  // الأهداف المتقبلة: نقطة لكل هدفين
  const gc = line.goals_conceded ?? 0;
  push('goals_conceded', gc, Math.trunc(gc / 2) * valueFor(cfg, 'goals_conceded', pos));
  // السيفز: نقطة لكل 3
  const sv = line.saves ?? 0;
  push('saves', sv, Math.trunc(sv / 3) * valueFor(cfg, 'saves', pos));
  // الـ DC: نقط ثابتة لو عدّى العتبة
  const dc = line.defensive_contribution ?? 0;
  const th = thresholds[pos];
  if (th !== undefined && dc >= th) push('defensive_contribution', dc, valueFor(cfg, 'defensive_contribution', pos));

  return { total: items.reduce((s, i) => s + i.points, 0), breakdown: items };
}

/** شكل عنصر في /api/event/{gw}/live/ */
export interface LiveElement {
  id: number;
  stats: StatLine & { total_points: number };
  explain: { fixture: number; stats: { identifier: string; value: number; points: number }[] }[];
}

/**
 * نقط لاعب في جولة من ملف الـ live.
 * ماتش واحد أو أقل: من stats مباشرة (أدق، لأن فيها الـ DC والأهداف المتقبلة حتى لو مجابوش نقط).
 * أكتر من ماتش: كل ماتش لوحده من قيم explain.
 */
export function scoreLiveElement(el: LiveElement, pos: Position, rules: ScoringRules): number {
  if (el.explain.length <= 1) return scoreStatLine(el.stats, pos, rules).total;
  let total = 0;
  for (const f of el.explain) {
    const line: StatLine = { minutes: 0 };
    for (const s of f.stats) (line as unknown as Record<string, number>)[s.identifier] = s.value;
    total += scoreStatLine(line, pos, rules).total;
  }
  return total;
}
