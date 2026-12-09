/**
 * واجهة الـ Web Worker: بنبعت طلب ونستنى الرد. والخطة بتتحسب مرة واحدة وبتفضل في الميموري لحد ما الموديل أو الفريق يتغير.
 */
import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_SETTINGS, expandStats, type Move, type PlanSettings, type PlayerStats } from '@fpl/core';
import { api, cachedGet, getToken } from './api';
import type { AccuracyResult, AnalysisResult, BrainRequest, ManualResult, ModelInputsView, PlanResult } from './brainTypes';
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

export interface PlanState {
  loading: boolean;
  error: string;
  result: PlanResult | null;
  team: TeamView | null;
  prefs: PlanSettings;
  offline: boolean;
  at: number | null;
}

let memo: { key: string; result: PlanResult } | null = null;
const listeners = new Set<() => void>();

/** الخطة (بتتحسب على الموبايل في الـ worker). force: إعادة حساب حتى لو مفيش جديد */
export function usePlan(force = 0): PlanState {
  const [st, setSt] = useState<PlanState>({ loading: true, error: '', result: memo?.result ?? null, team: null, prefs: DEFAULT_SETTINGS.plan, offline: false, at: null });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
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
        const key = `${model.data.modelAt}|${model.data.playersAt}|${team.data.team.builtAt}|${JSON.stringify(prefs)}|${team.data.team.freeTransfers.effective}`;
        if (alive) setSt((s) => ({ ...s, team: team.data, prefs, offline: model.offline || team.offline, at: Math.min(model.at, team.at) }));
        if (!memo || memo.key !== key || force) {
          const result = await ask<PlanResult>({ type: 'plan', model: model.data, team: team.data.team, prefs });
          memo = { key, result };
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
