/**
 * تبديلات عملتها في الأبلكيشن الرسمي ولسه مش باينة (FPL بيخبيها لحد الديدلاين، D4).
 * بنسجلها على الجهاز بس، ونطبّقها على الفريق قبل الحساب. ومبتتسجلش أي بيانات دخول.
 */
import type { SquadPlayer, TeamSummary } from './team';

export interface RecordedMove {
  out: number;
  in: number;
}

export interface RecordedTransfers {
  teamId: number;
  /** الجولة الجاية وقت التسجيل (freeTransfers.forEvent) */
  gw: number;
  moves: RecordedMove[];
  at: number;
}

/** بيانات اللاعب الداخل اللي محتاجينها (من صفوف الموديل) */
export interface IncomingInfo {
  id: number;
  name: string;
  team: number;
  elementType: number;
  now: number;
  status?: string;
  chance?: number | null;
  news?: string;
}

export interface AppliedRecorded {
  team: TeamSummary;
  /** التبديلات اللي اتطبقت فعلًا */
  applied: RecordedMove[];
  /** نقط الخصم بسبب التبديلات المسجلة (لو عديت المجاني) */
  hits: number;
  /** البنك بقى بالسالب: التسجيل غلط غالبًا */
  overBudget: boolean;
}

/** التسجيل لسه صالح؟ (نفس الفريق ونفس الجولة الجاية: بعد الديدلاين السيرفر بيشوف التبديلات لوحده) */
export function recordedValid(t: TeamSummary, r: RecordedTransfers | null | undefined): boolean {
  return !!r && r.teamId === t.teamId && r.gw === t.freeTransfers.forEvent && t.event < r.gw && r.moves.length > 0;
}

/**
 * يطبّق التبديلات المسجلة: اللاعب الخارج يطلع بسعر بيعه، والداخل يدخل بسعره دلوقتي (وسعر بيعه = سعر شراه)،
 * والبنك يتظبط، والتبديلات المجانية تقل، واللي بعد المجاني -4.
 * تبديلة مبقتش منطقية (الخارج مش في الفريق، أو الداخل موجود) بتتشال لوحدها.
 */
export function applyRecorded(t: TeamSummary, moves: RecordedMove[], info: (id: number) => IncomingInfo | undefined): AppliedRecorded {
  const squad = t.squad.map((s) => ({ ...s }));
  let bank = t.bank;
  const applied: RecordedMove[] = [];
  for (const m of moves) {
    const k = squad.findIndex((s) => s.id === m.out);
    if (k < 0 || squad.some((s) => s.id === m.in)) continue;
    const inf = info(m.in);
    const old = squad[k]!;
    if (!inf || inf.elementType !== old.elementType) continue;
    const fresh: SquadPlayer = {
      id: inf.id, name: inf.name, team: inf.team, elementType: inf.elementType, position: old.position, multiplier: old.multiplier,
      isCaptain: old.isCaptain, isVice: old.isVice, purchase: inf.now, now: inf.now, sell: inf.now,
      status: inf.status ?? 'a', chance: inf.chance ?? null, news: inf.news ?? '', eventPoints: 0,
    };
    bank += old.sell - inf.now;
    squad[k] = fresh;
    applied.push(m);
  }
  const ft = t.freeTransfers;
  const n = applied.length;
  const hits = Math.max(0, n - ft.effective);
  const left = Math.max(0, ft.effective - n);
  const team: TeamSummary = {
    ...t, squad, bank,
    value: squad.reduce((a, s) => a + s.now, 0),
    sellValue: squad.reduce((a, s) => a + s.sell, 0) + bank,
    freeTransfers: { ...ft, effective: left, override: ft.override === null ? null : left },
  };
  return { team, applied, hits, overBudget: bank < 0 };
}
