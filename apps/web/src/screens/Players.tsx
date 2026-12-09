import { useEffect, useMemo, useState } from 'preact/hooks';
import type { PlayerRow, PlayerStats } from '@fpl/core';
import { cachedGet } from '../api';
import { useAnalysis } from '../brain';
import { getCompare, POS_EN, price, r1, row, setCompare, STATUS_DOT, sum, toggleCompare } from '../analysisUi';
import { navigate, useRoute } from '../router';
import type { TeamView } from '../types';
import { Btn, Card, ErrorBox, Note, Skeleton, Updated } from '../ui';

type SortKey = 'xp1' | 'xp6' | 'value' | 'owned' | 'form' | 'points' | 'xgi' | 'price' | 'net' | 'rise' | 'fall';

interface Filter {
  q: string;
  pos: number;
  team: number;
  maxPrice: number;
  sort: SortKey;
  diff: boolean;
  avail: boolean;
}

const DEFAULT: Filter = { q: '', pos: 0, team: 0, maxPrice: 0, sort: 'xp6', diff: false, avail: false };
const SAVED_KEY = 'fpl.filters';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'xp6', label: 'متوقع 6 جولات' },
  { key: 'xp1', label: 'متوقع الجولة الجاية' },
  { key: 'value', label: 'متوقع لكل مليون' },
  { key: 'xgi', label: 'xG + xA' },
  { key: 'form', label: 'الفورمة' },
  { key: 'points', label: 'النقط' },
  { key: 'owned', label: 'الملكية' },
  { key: 'net', label: 'صافي الشرا الجولة دي' },
  { key: 'rise', label: 'هيغلى الليلة' },
  { key: 'fall', label: 'هيرخص الليلة' },
  { key: 'price', label: 'السعر' },
];

/** الديفرنشال: ملكية أقل من 10% */
const DIFF_MAX = 10;

function loadSaved(): { name: string; f: Filter }[] {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
    return Array.isArray(v) ? v.slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function Players() {
  const { search } = useRoute();
  const a = useAnalysis();
  const [f, setF] = useState<Filter>(() => {
    const sp = new URLSearchParams(search);
    return { ...DEFAULT, sort: (sp.get('sort') as SortKey) || DEFAULT.sort, diff: sp.get('diff') === '1' };
  });
  const [saved, setSaved] = useState(loadSaved);
  const [cmp, setCmp] = useState<number[]>(getCompare);
  const [limit, setLimit] = useState(50);
  const [mine, setMine] = useState<Set<number>>(new Set());
  useEffect(() => {
    cachedGet<TeamView>('/api/team')
      .then((r) => setMine(new Set((r.data.team?.squad ?? []).map((p) => p.id))))
      .catch(() => {});
  }, []);
  const set = (p: Partial<Filter>) => {
    setF((x) => ({ ...x, ...p }));
    setLimit(50);
  };

  const xp = a.result?.xp ?? {};
  const st = a.stats;
  const metric = (r: PlayerRow, k: SortKey, s?: PlayerStats): number => {
    const id = row.id(r);
    switch (k) {
      case 'xp1':
        return xp[id]?.[0] ?? 0;
      case 'xp6':
        return sum(xp[id]);
      case 'value':
        return sum(xp[id]) / (row.price(r) / 10);
      case 'owned':
        return row.owned(r);
      case 'form':
        return row.form(r);
      case 'points':
        return row.points(r);
      case 'xgi':
        return (s?.xg ?? 0) + (s?.xa ?? 0);
      case 'price':
        return row.price(r);
      case 'net':
        return (s?.transfersIn ?? 0) - (s?.transfersOut ?? 0);
      case 'rise':
        return s?.pricePct ?? 0;
      case 'fall':
        return -(s?.pricePct ?? 0);
    }
  };

  const list = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return (a.model?.players ?? [])
      .filter((r) => row.status(r) !== 'u')
      .filter((r) => !q || row.name(r).toLowerCase().includes(q))
      .filter((r) => !f.pos || row.type(r) === f.pos)
      .filter((r) => !f.team || row.team(r) === f.team)
      .filter((r) => !f.maxPrice || row.price(r) <= f.maxPrice)
      .filter((r) => !f.diff || row.owned(r) < DIFF_MAX)
      .filter((r) => !f.avail || row.status(r) === 'a')
      .map((r) => ({ r, v: metric(r, f.sort, st.get(row.id(r))) }))
      .sort((x, y) => y.v - x.v);
  }, [a.model, a.result, st, f]);

  const teams = useMemo(() => Object.entries(a.model?.teamNames ?? {}).sort((x, y) => x[1].localeCompare(y[1])), [a.model]);
  const fmtMetric = (v: number, k: SortKey) =>
    k === 'owned' ? `${v.toFixed(1)}%` : k === 'price' ? price(v) : k === 'net' ? v.toLocaleString('en-US') : k === 'rise' || k === 'fall' ? `${Math.round(v)}%` : r1(v);

  const saveCurrent = () => {
    const name = prompt('اسم الفلتر؟')?.trim();
    if (!name) return;
    const next = [{ name: name.slice(0, 24), f }, ...saved.filter((s) => s.name !== name)].slice(0, 10);
    setSaved(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  };
  const removeSaved = (name: string) => {
    const next = saved.filter((s) => s.name !== name);
    setSaved(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  };

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2">
        <h1 class="text-lg font-bold">كل اللعيبة</h1>
      </header>

      <input
        type="search"
        value={f.q}
        onInput={(e) => set({ q: (e.target as HTMLInputElement).value })}
        placeholder="دوّر باسم اللاعب (بالإنجليزي)"
        class="min-h-11 w-full rounded-xl border border-line bg-card2 px-3 text-[17px]"
      />

      <div class="flex gap-1.5 overflow-x-auto pb-1">
        {[0, 1, 2, 3, 4].map((p) => (
          <button key={p} onClick={() => set({ pos: p })} class={`min-h-9 shrink-0 rounded-full border px-3 text-sm ${f.pos === p ? 'border-brand bg-brand/15 text-brand' : 'border-line bg-card2'}`}>
            {p ? POS_EN[p] : 'الكل'}
          </button>
        ))}
        <button onClick={() => set({ diff: !f.diff })} class={`min-h-9 shrink-0 rounded-full border px-3 text-sm ${f.diff ? 'border-brand2 bg-brand2/15 text-brand2' : 'border-line bg-card2'}`}>
          ديفرنشال (&lt;{DIFF_MAX}%)
        </button>
        <button onClick={() => set({ avail: !f.avail })} class={`min-h-9 shrink-0 rounded-full border px-3 text-sm ${f.avail ? 'border-brand2 bg-brand2/15 text-brand2' : 'border-line bg-card2'}`}>
          متاح بس
        </button>
      </div>

      <div class="grid grid-cols-3 gap-2 text-sm">
        <select value={f.sort} onChange={(e) => set({ sort: (e.target as HTMLSelectElement).value as SortKey })} class="min-h-10 rounded-xl border border-line bg-card2 px-2">
          {SORTS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
        <select value={f.team} onChange={(e) => set({ team: Number((e.target as HTMLSelectElement).value) })} class="min-h-10 rounded-xl border border-line bg-card2 px-2">
          <option value={0}>كل الفرق</option>
          {teams.map(([id, n]) => (
            <option key={id} value={id}>
              {n}
            </option>
          ))}
        </select>
        <select value={f.maxPrice} onChange={(e) => set({ maxPrice: Number((e.target as HTMLSelectElement).value) })} class="min-h-10 rounded-xl border border-line bg-card2 px-2">
          <option value={0}>أي سعر</option>
          {[45, 50, 55, 60, 65, 70, 80, 90, 100, 120].map((p) => (
            <option key={p} value={p}>
              لحد {price(p)}
            </option>
          ))}
        </select>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        {saved.map((s) => (
          <span key={s.name} class="flex items-center rounded-full border border-line bg-card2 text-sm">
            <button class="min-h-9 ps-3 pe-1" onClick={() => set(s.f)}>
              {s.name}
            </button>
            <button class="min-h-9 px-2 text-mute" aria-label={`امسح ${s.name}`} onClick={() => removeSaved(s.name)}>
              ×
            </button>
          </span>
        ))}
        <button class="min-h-9 rounded-full border border-dashed border-line px-3 text-sm text-mute" onClick={saveCurrent}>
          + احفظ الفلتر ده
        </button>
      </div>

      {cmp.length > 0 && (
        <div class="flex items-center gap-2">
          <Btn class="flex-1" onClick={() => navigate(`/compare?ids=${cmp.join(',')}`)} disabled={cmp.length < 2}>
            قارن ({cmp.length}/3)
          </Btn>
          <Btn
            kind="ghost"
            onClick={() => {
              setCompare([]);
              setCmp([]);
            }}
          >
            امسح
          </Btn>
        </div>
      )}

      {a.loading && <Skeleton h="h-96" />}
      {a.error === 'pending' && <Note>الموديل لسه بيتحسب على السيرفر. ارجع بعد شوية.</Note>}
      {a.error && a.error !== 'pending' && <ErrorBox>{a.error}</ErrorBox>}

      {list.length > 0 && (
        <Card class="!p-0">
          <div class="flex items-center justify-between border-b border-line px-3 py-2 text-xs text-mute">
            <span>{list.length} لاعب</span>
            <span>{SORTS.find((s) => s.key === f.sort)?.label}</span>
          </div>
          <ul class="divide-y divide-line">
            {list.slice(0, limit).map(({ r, v }) => {
              const id = row.id(r);
              const inCmp = cmp.includes(id);
              return (
                <li key={id} class="flex items-center gap-2 px-3 py-2">
                  <button
                    aria-label="قارن"
                    onClick={() => setCmp(toggleCompare(id))}
                    class={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border text-xs ${inCmp ? 'border-brand2 bg-brand2/20 text-brand2' : 'border-line text-mute'}`}
                  >
                    {inCmp ? '✓' : '⇄'}
                  </button>
                  <button class="min-w-0 flex-1 text-start" onClick={() => navigate(`/player?id=${id}`)}>
                    <span class="block truncate font-medium">
                      {mine.has(id) && <span class="me-1">⭐</span>}
                      <bdi>{row.name(r)}</bdi> {STATUS_DOT[row.status(r)]}
                    </span>
                    <span class="block text-xs text-mute ltr text-end">
                      {a.team(row.team(r))} · {POS_EN[row.type(r)]} · £{price(row.price(r))} · {row.owned(r).toFixed(1)}%
                    </span>
                  </button>
                  <span class="w-14 text-center ltr">
                    <span class="block text-[17px] font-semibold">{fmtMetric(v, f.sort)}</span>
                    {f.sort !== 'xp6' && <span class="block text-[12px] text-mute">6ج {r1(sum(xp[id]))}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {list.length > limit && (
            <button class="min-h-11 w-full border-t border-line text-sm text-brand2" onClick={() => setLimit(limit + 50)}>
              اعرض أكتر
            </button>
          )}
        </Card>
      )}
      {a.model && <Updated at={a.model.playersAt} offline={a.offline} />}
    </main>
  );
}
