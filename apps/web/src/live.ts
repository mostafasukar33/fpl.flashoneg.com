/**
 * اللايف على الموبايل: event/{gw}/live و fixtures?event={gw} من الـ proxy (كاش 60 ثانية على السيرفر)،
 * والحساب كله هنا (D1). بيتحدث لوحده كل دقيقة طول ما فيه ماتش شغال والشاشة مفتوحة.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { buildLive, type LiveContext, type LiveElementRaw, type LiveFixtureRaw } from '@fpl/core';
import { api, cachedGet } from './api';
import type { ModelInputsView } from './brainTypes';

export interface PlayerMeta {
  name: (id: number) => string;
  team: Map<number, number>;
  type: (id: number) => number;
}

let metaMemo: PlayerMeta | null = null;

export async function playerMeta(): Promise<PlayerMeta> {
  if (metaMemo) return metaMemo;
  const m = await cachedGet<ModelInputsView>('/api/model');
  const names = new Map<number, string>();
  const team = new Map<number, number>();
  const type = new Map<number, number>();
  for (const r of m.data.players ?? []) {
    names.set(r[0], r[1]);
    team.set(r[0], r[2]);
    type.set(r[0], r[3]);
  }
  metaMemo = { name: (id) => names.get(id) ?? `#${id}`, team, type: (id) => type.get(id) ?? 3 };
  return metaMemo;
}

export interface LiveState {
  ctx: LiveContext | null;
  meta: PlayerMeta | null;
  fixtures: LiveFixtureRaw[];
  error: string;
  at: number | null;
  /** في ماتش شغال دلوقتي */
  running: boolean;
  refresh: () => void;
}

export function useLive(gw: number | null): LiveState {
  const [raw, setRaw] = useState<{ live: LiveElementRaw[]; fx: LiveFixtureRaw[]; at: number } | null>(null);
  const [meta, setMeta] = useState<PlayerMeta | null>(metaMemo);
  const [error, setError] = useState('');
  const [n, setN] = useState(0);

  useEffect(() => {
    if (!gw) return;
    let alive = true;
    Promise.all([
      api<{ elements: LiveElementRaw[] }>('GET', `/api/fpl/event/${gw}/live/`),
      api<LiveFixtureRaw[]>('GET', `/api/fpl/fixtures/?event=${gw}`),
      playerMeta(),
    ])
      .then(([live, fx, m]) => {
        if (!alive) return;
        setRaw({ live: live.elements, fx, at: Date.now() });
        setMeta(m);
        setError('');
      })
      .catch((e) => alive && setError(String(e?.message ?? e)));
    return () => {
      alive = false;
    };
  }, [gw, n]);

  const ctx = useMemo(() => (raw && meta && gw ? buildLive(gw, raw.live, raw.fx, meta.team) : null), [raw, meta, gw]);
  const running = !!raw?.fx.some((f) => f.started && !f.finished_provisional);

  // تحديث كل دقيقة وقت الماتشات، والشاشة قدامك
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => document.visibilityState === 'visible' && setN((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, [running]);

  return { ctx, meta, fixtures: ctx?.fixtures ?? [], error, at: raw?.at ?? null, running, refresh: () => setN((x) => x + 1) };
}

export const STATE_AR = { pending: 'لسه', live: 'شغال', done: 'خلص' } as const;
