/**
 * واجهة الـ Web Worker: بنبعت طلب ونستنى الرد. والخطة بتتحسب مرة واحدة وبتفضل في الميموري لحد ما الموديل أو الفريق يتغير.
 */
import { useEffect, useState } from 'preact/hooks';
import { applyRecorded, DEFAULT_SETTINGS, expandStats, recordedValid, type Move, type PlanSettings, type PlayerRow, type PlayerStats, type RecordedTransfers, type TeamSummary } from '@fpl/core';
import { api, cachedGet, getToken, peekCache } from './api';
import { idbGet, idbSet } from './idb';
import type { RateSquadsResult, SandboxResult, SwapOptionsResult, AccuracyResult, AnalysisResult, BrainRequest, ManualResult, ModelInputsView, PlanResult, RatingResult, RatingTeam } from './brainTypes';
import type { SettingsView, TeamView } from './types';

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./brain.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
    const w = waiting.get(e.data.id);
    if (!w) return;
    waiting.delete(e.data.id);
    if (e.data.ok) w.ok(e.data.result);
    else w.fail(new Error(e.data.error));
  };
  return worker;
}

export function ask<T>(req: BrainRequest): Promise<T> {
  const id = ++seq;
  return new Promise<T>((ok, fail) => {
    waiting.set(id, { ok, fail });
    getWorker().postMessage({ ...req, id });
  });
}

// ───────────── تبديلات عملتها في FPL (لسه مش باينة لحد الديدلاين، D4) ─────────────

const RECORDED_KEY = 'fpl.recorded';

export const getRecorded = (): RecordedTransfers | null => {
  try {
    return JSON.parse(localStorage.getItem(RECORDED_KEY) ?? 'null');
  } catch {
    return null;
  }
};

/** يسجّل تبديلات (على الجهاز بس) فوق اللي متسجل قبل كده لنفس الجولة */
export function recordMoves(t: TeamSummary, moves: Move[]): void {
  const old = getRecorded();
  const base = old && recordedValid(t, old) ? old.moves : [];
  const rec: RecordedTransfers = { teamId: t.teamId, gw: t.freeTransfers.forEvent, moves: [...base, ...moves.map((m) => ({ out: m.out, in: m.in }))], at: Date.now() };
  localStorage.setItem(RECORDED_KEY, JSON.stringify(rec));
  clearPlanner();
}

/** تبديلات المخطط كانت محسوبة على الفريق القديم: بنمسحها لما التسجيل يتغير */
function clearPlanner() {
  for (const k of Object.keys(localStorage)) if (k.startsWith('fpl.planner.')) localStorage.removeItem(k);
}

export function clearRecorded() {
  localStorage.removeItem(RECORDED_KEY);
  clearPlanner();
}

/** بصمة التسجيل الحالي لفريق (عشان نعرف إن التقييم المحفوظ اتحسب عليه ولا لأ) */
export function recordedKey(t: TeamSummary): string {
  const r = getRecorded();
  return r && recordedValid(t, r) ? r.moves.map((m) => `${m.out}>${m.in}`).join(',') : '';
}

export interface RecordedView {
  moves: { out: number; in: number; outName: string; inName: string }[];
  hits: number;
  overBudget: boolean;
}

/** الفريق بعد التبديلات المسجلة (ولو التسجيل قديم: بيتمسح لوحده، لأن السيرفر بقى شايف الفريق الجديد) */
export function withRecorded(t: TeamSummary, rows: PlayerRow[]): { team: TeamSummary; recorded: RecordedView | null } {
  const rec = getRecorded();
  if (!rec) return { team: t, recorded: null };
  if (!recordedValid(t, rec)) {
    if (rec.teamId === t.teamId && t.event >= rec.gw) clearRecorded();
    return { team: t, recorded: null };
  }
  const byId = new Map(rows.map((r) => [r[0], r]));
  const name = (id: number) => (byId.get(id)?.[1] as string | undefined) ?? t.squad.find((s) => s.id === id)?.name ?? `#${id}`;
  const r = applyRecorded(t, rec.moves, (id) => {
    const x = byId.get(id);
    return x ? { id, name: x[1], team: x[2], elementType: x[3], now: x[4], status: x[5], chance: x[6], news: x[7] } : undefined;
  });
  if (!r.applied.length) return { team: t, recorded: null };
  return { team: r.team, recorded: { moves: r.applied.map((m) => ({ ...m, outName: name(m.out), inName: name(m.in) })), hits: r.hits, overBudget: r.overBudget } };
}

export interface PlanState {
  recorded: RecordedView | null;
  loading: boolean;
  error: string;
  result: PlanResult | null;
  team: TeamView | null;
  prefs: PlanSettings;
  offline: boolean;
  at: number | null;
}

/** disk: جاية من الموبايل مش من حساب الجلسة دي (بتتعرض على طول، بس بتتحسب تاني مرة عشان المخطط والتجربة يلاقوا الحساب جاهز في الـ worker) */
let memo: { key: string; result: PlanResult; disk?: boolean } | null = null;

/**
 * آخر نتيجة محفوظة على الموبايل (D61): الخطة والتقييم بيفتحوا بيها على طول بدل ما تستنى الحساب،
 * وبعدها لو البيانات اتغيرت بتتحسب من جديد وتتبدل لوحدها.
 */
const savedKey = (name: string) => `${getToken()?.slice(0, 8) ?? 'anon'}:brain:${name}`;
async function loadSaved<T>(name: string): Promise<{ key: string; result: T } | undefined> {
  try {
    return await idbGet<{ key: string; result: T }>('cache', savedKey(name));
  } catch {
    return undefined;
  }
}
function save(name: string, key: string, result: unknown) {
  idbSet('cache', savedKey(name), { key, result }).catch(() => {});
}
const listeners = new Set<() => void>();

/** الخطة (بتتحسب على الموبايل في الـ worker). force: إعادة حساب حتى لو مفيش جديد */
export function usePlan(force = 0): PlanState {
  const [st, setSt] = useState<PlanState>({ recorded: null, loading: true, error: '', result: memo?.result ?? null, team: null, prefs: DEFAULT_SETTINGS.plan, offline: false, at: null });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (!memo) {
          const [saved, tv] = await Promise.all([loadSaved<PlanResult>('plan'), peekCache<TeamView>('/api/team')]);
          if (saved && !memo) {
            memo = { ...saved, disk: true };
            if (alive) setSt((s) => ({ ...s, result: saved.result, team: s.team ?? (tv && !tv.data.pending ? tv.data : null) }));
          }
        }
        const [model, team, settings] = await Promise.all([
          cachedGet<ModelInputsView>('/api/model'),
          cachedGet<TeamView>('/api/team'),
          cachedGet<SettingsView>('/api/settings'),
        ]);
        const prefs = settings.data.settings.plan ?? DEFAULT_SETTINGS.plan;
        if (model.data.pending || team.data.pending) {
          if (alive) setSt((s) => ({ ...s, loading: false, team: team.data.pending ? null : team.data, error: 'pending' }));
          return;
        }
        const w = withRecorded(team.data.team, model.data.players);
        const view: TeamView = { ...team.data, team: w.team };
        const key = `brief1-${model.data.modelAt}|${model.data.playersAt}|${team.data.team.builtAt}|${JSON.stringify(prefs)}|${w.team.freeTransfers.effective}|${JSON.stringify(w.recorded?.moves ?? [])}`;
        if (alive) setSt((s) => ({ ...s, team: view, recorded: w.recorded, prefs, offline: model.offline || team.offline, at: Math.min(model.at, team.at) }));
        if (!memo || memo.key !== key || force || memo.disk) {
          const result = await ask<PlanResult>({ type: 'plan', model: model.data, team: w.team, prefs });
          memo = { key, result };
          save('plan', key, result);
          listeners.forEach((l) => l());
        }
        if (alive) setSt((s) => ({ ...s, loading: false, error: '', result: memo!.result }));
      } catch (e) {
        if (alive) setSt((s) => ({ ...s, loading: false, error: String((e as Error).message ?? e) }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [force]);
  return st;
}

export const manual = (moves: Move[][]) => ask<ManualResult>({ type: 'manual', moves });
/** تقييم سريع لتشكيلات (المخطط). لازم التقييم يكون اتحسب الأول (useRating) */
export const rateSquads = (squads: number[][], from: number, hits = 0) => ask<RateSquadsResult>({ type: 'rateSquads', squads, from, hits });
/** التجربة على الملعب ("تقييمي"): تقييم تشكيلة وأحسن 11 فيها. لازم التقييم يكون اتحسب الأول (useRating لفريقك) */
export const sandbox = (squad: number[], hits: number) => ask<SandboxResult>({ type: 'sandbox', squad, hits });
/** بدايل لاعب في التجربة: اقتراح الأبلكيشن الأول، وبعده الأحسن في فلوسك، والأقوى اللي فلوسك مش هتكفيهم */
export const swapOpts = (squad: number[], out: number, budget: number, pin: number | null, query = '') =>
  ask<SwapOptionsResult>({ type: 'swapOptions', squad, out, budget, pin, query });
export const accuracy = () => ask<AccuracyResult>({ type: 'accuracy', token: getToken() ?? '' });

/** يبعت الخطة اللي اختارتها للسيرفر عشان تذكير الديدلاين يمشي عليها */
export async function sendPlan(summary: unknown): Promise<boolean> {
  try {
    await api('PUT', '/api/plan', { plan: summary });
    return true;
  } catch {
    return false;
  }
}

export interface AnalysisState {
  loading: boolean;
  error: string;
  model: ModelInputsView | null;
  result: AnalysisResult | null;
  stats: Map<number, PlayerStats>;
  team: (id: number) => string;
  at: number | null;
  offline: boolean;
}

let aMemo: { key: string; model: ModelInputsView; result: AnalysisResult; stats: Map<number, PlayerStats> } | null = null;

/** بيانات صفحات التحليل: الموديل من /api/model (نفس الكاش)، والحساب في الـ worker مرة واحدة لكل نسخة موديل */
export function useAnalysis(): AnalysisState {
  const teamFn = (m: ModelInputsView | null) => (id: number) => m?.teamNames?.[id] ?? `#${id}`;
  const [st, setSt] = useState<AnalysisState>(() => ({
    loading: !aMemo, error: '', model: aMemo?.model ?? null, result: aMemo?.result ?? null, stats: aMemo?.stats ?? new Map(), team: teamFn(aMemo?.model ?? null), at: null, offline: false,
  }));
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const m = await cachedGet<ModelInputsView>('/api/model');
        if (m.data.pending) {
          if (alive) setSt((s) => ({ ...s, loading: false, error: 'pending' }));
          return;
        }
        const key = `${m.data.modelAt}|${m.data.playersAt}`;
        if (!aMemo || aMemo.key !== key) {
          const result = await ask<AnalysisResult>({ type: 'analysis', model: m.data });
          aMemo = { key, model: m.data, result, stats: expandStats(m.data.stats ?? []) };
        }
        const a = aMemo;
        if (alive) setSt({ loading: false, error: '', model: a.model, result: a.result, stats: a.stats, team: teamFn(a.model), at: m.at, offline: m.offline });
      } catch (e) {
        if (alive) setSt((s) => ({ ...s, loading: false, error: String((e as Error).message ?? e) }));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  return st;
}

// ───────────── تقييم الفريق ─────────────

export interface RatingState {
  recorded: RecordedView | null;
  loading: boolean;
  error: string;
  result: RatingResult | null;
  team: TeamView | null;
  at: number | null;
  offline: boolean;
}

const rMemo = new Map<string, RatingResult>();
/** التقييمات اللي جاية من الموبايل (بتتعرض على طول وبتتحسب تاني مرة، زي الخطة) */
const rDisk = new Set<string>();
const SUMMARY_KEY = 'fpl.rating';

/** ملخص صغير لآخر تقييم لفريقك (للكارت في الرئيسية، من غير ما نعيد الحساب كل مرة) */
export interface RatingSummary {
  key: string;
  score: number;
  exact: boolean;
  weak: { name: string; reason: string } | null;
  typicalDiff: number | null;
  at: number;
  /** التبديلات المسجلة اللي اتحسب عليها (recordedKey) */
  rec?: string;
}
export const lastRatingSummary = (): RatingSummary | null => {
  try {
    return JSON.parse(localStorage.getItem(SUMMARY_KEY) ?? 'null');
  } catch {
    return null;
  }
};

async function publicTeam(id: number, gw: number): Promise<RatingTeam> {
  const [entry, picks] = await Promise.all([
    api<{ name: string; player_first_name: string; player_last_name: string }>('GET', `/api/fpl/entry/${id}/`),
    api<{ picks: { element: number }[]; entry_history: { bank: number }; active_chip: string | null }>('GET', `/api/fpl/entry/${id}/event/${gw}/picks/`),
  ]);
  return { key: `entry:${id}`, name: entry.name, squad: picks.picks.map((p) => ({ id: p.element, sell: 0 })), bank: picks.entry_history?.bank ?? 0, approxSell: true };
}

/**
 * التقييم (بيتحسب على الموبايل في الـ worker). otherId: فريق تاني بالـ Team ID من تشكيلته العامة (من غير تسجيل دخول).
 * لفريقك: "علّي تقييمك" وقدام الأول في أول دوري خاص بتتابعه.
 */
export function useRating(otherId: number | null, force = 0): RatingState {
  const [st, setSt] = useState<RatingState>({ recorded: null, loading: true, error: '', result: null, team: null, at: null, offline: false });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        // تقييم فريقك: افتح بآخر واحد محفوظ على طول
        if (!otherId && !rMemo.size) {
          const [saved, tv] = await Promise.all([loadSaved<RatingResult>('rating'), peekCache<TeamView>('/api/team')]);
          if (saved && !rMemo.size) {
            rMemo.set(saved.key, saved.result);
            rDisk.add(saved.key);
            if (alive && tv && !tv.data.pending) setSt((s) => ({ ...s, result: saved.result, team: s.team ?? tv.data }));
          }
        }
        const [model, team, settings] = await Promise.all([cachedGet<ModelInputsView>('/api/model'), cachedGet<TeamView>('/api/team'), cachedGet<SettingsView>('/api/settings')]);
        if (model.data.pending || team.data.pending) {
          if (alive) setSt((s) => ({ ...s, loading: false, error: 'pending' }));
          return;
        }
        const w = withRecorded(team.data.team, model.data.players);
        const t = w.team;
        const prefs = settings.data.settings.plan ?? DEFAULT_SETTINGS.plan;
        const price = new Map(model.data.players.map((r) => [r[0], r[4]]));
        const fillSell = (x: RatingTeam): RatingTeam => ({ ...x, squad: x.squad.map((s) => ({ id: s.id, sell: s.sell || (price.get(s.id) as number) || 45 })) });
        const mine: RatingTeam = { key: `entry:${t.teamId}`, name: t.name, squad: t.squad.map((s) => ({ id: s.id, sell: s.sell })), bank: t.bank };
        const other = otherId && otherId !== t.teamId ? otherId : null;
        const recKey = JSON.stringify(w.recorded?.moves.map((m) => [m.out, m.in]) ?? []);
        const key = `${model.data.modelAt}|${model.data.playersAt}|${t.builtAt}|${other ?? ''}|${JSON.stringify(prefs)}|${recKey}`;
        if (alive) setSt((s) => ({ ...s, recorded: w.recorded, team: { ...team.data, team: t }, at: Math.min(model.at, team.at), offline: model.offline || team.offline }));
        let result = rMemo.get(key);
        if (!result || force || rDisk.has(key)) {
          rDisk.delete(key);
          let req: RatingTeam = mine;
          let rivals: RatingTeam[] = [];
          if (other) req = fillSell(await publicTeam(other, t.event));
          else {
            // الأول في أول دوري خاص بتتابعه (ولو انت الأول: التاني)
            const lg = t.leagues.find((l) => !team.data.followed || team.data.followed.includes(l.id));
            if (lg) {
              try {
                const s = await api<{ standings: { results: { entry: number; rank: number }[] } }>('GET', `/api/fpl/leagues-classic/${lg.id}/standings/`);
                const top = s.standings.results.find((r) => r.entry !== t.teamId);
                if (top) rivals = [{ ...fillSell(await publicTeam(top.entry, t.event)), key: `leader:${top.entry}:${top.rank}:${lg.name}` }];
              } catch {
                // من غير المقارنة
              }
            }
          }
          result = await ask<RatingResult>({ type: 'rating', model: model.data, team: req, prefs, upgrades: other ? null : t, rivals });
          rMemo.set(key, result);
          if (!other) {
            save('rating', key, result);
            const pm = new Map(result.players.map((p) => [p.id, p]));
            const w = result.mine.weak[0];
            const sum: RatingSummary = {
              key: `${model.data.modelAt}|${t.builtAt}|${recKey}`, score: Math.round(result.mine.score), exact: result.exact,
              weak: w ? { name: pm.get(w.id)?.name ?? '', reason: w.reasons[0] ?? 'better' } : null,
              typicalDiff: result.mine.typical ? Math.round(result.mine.typical.diff * 10) / 10 : null, at: Date.now(), rec: recordedKey(team.data.team),
            };
            localStorage.setItem(SUMMARY_KEY, JSON.stringify(sum));
          }
        }
        if (alive) setSt((s) => ({ ...s, loading: false, error: '', result: result! }));
      } catch (e) {
        if (alive) setSt((s) => ({ ...s, loading: false, error: String((e as Error).message ?? e) }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [otherId, force]);
  return st;
}
