import { useEffect, useMemo, useState } from 'preact/hooks';
import type { PlayerRow, PlayerStats } from '@fpl/core';
import { cachedGet } from '../api';
import { useAnalysis } from '../brain';
import { getCompare, POS_SHORT, price, r1, row, setCompare, sum, toggleCompare } from '../analysisUi';
import { navigate, useRoute } from '../router';
import type { TeamView } from '../types';
import { Badge, Btn, Card, ErrorBox, Icon, Money, Note, Page, PageHeader, Pill, ScrollRow, Select, Skeleton, TeamTag, Updated } from '../ui';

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
  { key: 'rise', label: 'سعره هيزيد الليلة' },
  { key: 'fall', label: 'سعره هيقل الليلة' },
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
    <Page>
      <PageHeader title="كل اللاعبين" back />

      <div class="relative">
        <Icon name="search" class="pointer-events-none absolute start-3 top-1/2 h-5 w-5 -translate-y-1/2 text-mute" />
        <input
          type="search"
          value={f.q}
          onInput={(e) => set({ q: (e.target as HTMLInputElement).value })}
          placeholder="دوّر باسم اللاعب (بالإنجليزي)"
          class="min-h-12 w-full rounded-xl border border-line bg-card ps-10 pe-3 text-base outline-none focus:border-brand"
        />
      </div>

      <ScrollRow>
        {[0, 1, 2, 3, 4].map((p) => (
          <Pill key={p} on={f.pos === p} onClick={() => set({ pos: p })}>
            {p ? POS_SHORT[p] : 'الكل'}
          </Pill>
        ))}
        <span class="w-px shrink-0 self-stretch bg-line" />
        <Pill on={f.diff} onClick={() => set({ diff: !f.diff })}>
          ديفرنشال (&lt;{DIFF_MAX}%)
        </Pill>
        <Pill on={f.avail} onClick={() => set({ avail: !f.avail })}>
          متاح بس
        </Pill>
      </ScrollRow>

      <div class="grid grid-cols-2 gap-2">
        <Select class="col-span-2" value={f.sort} onChange={(e: Event) => set({ sort: (e.target as HTMLSelectElement).value as SortKey })} aria-label="الترتيب">
          {SORTS.map((s) => (
            <option key={s.key} value={s.key}>
              رتّب بـ: {s.label}
            </option>
          ))}
        </Select>
        <Select value={f.team} onChange={(e: Event) => set({ team: Number((e.target as HTMLSelectElement).value) })} aria-label="الفريق">
          <option value={0}>كل الفرق</option>
          {teams.map(([id, n]) => (
            <option key={id} value={id}>
              {n}
            </option>
          ))}
        </Select>
        <Select value={f.maxPrice} onChange={(e: Event) => set({ maxPrice: Number((e.target as HTMLSelectElement).value) })} aria-label="السعر">
          <option value={0}>أي سعر</option>
          {[45, 50, 55, 60, 65, 70, 80, 90, 100, 120].map((p) => (
            <option key={p} value={p}>
              لحد {price(p)}
            </option>
          ))}
        </Select>
      </div>

      <ScrollRow>
        {saved.map((s) => (
          <span key={s.name} class="flex shrink-0 items-center rounded-full border border-line bg-card text-sm font-semibold">
            <button class="press min-h-10 ps-3.5 pe-1" onClick={() => set(s.f)}>
              {s.name}
            </button>
            <button class="press grid min-h-10 w-9 place-items-center text-mute" aria-label={`امسح ${s.name}`} onClick={() => removeSaved(s.name)}>
              <Icon name="x" class="h-4 w-4" />
            </button>
          </span>
        ))}
        <button class="press inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full border border-dashed border-line2 px-3.5 text-sm font-semibold text-mute" onClick={saveCurrent}>
          <Icon name="plus" class="h-4 w-4" />
          احفظ الفلتر ده
        </button>
      </ScrollRow>

      {cmp.length > 0 && (
        <div class="pop fade-in sticky bottom-24 z-10 flex items-center gap-2 rounded-2xl border border-line bg-raise p-2">
          <Btn class="flex-1" icon="swap" onClick={() => navigate(`/compare?ids=${cmp.join(',')}`)} disabled={cmp.length < 2}>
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
        <Card flush>
          <div class="flex items-center justify-between bg-card2/60 px-4 py-2 text-xs font-semibold text-mute">
            <span>{list.length} لاعب</span>
            <span>{SORTS.find((s) => s.key === f.sort)?.label}</span>
          </div>
          <ul class="divide-y divide-line border-t border-line">
            {list.slice(0, limit).map(({ r, v }) => {
              const id = row.id(r);
              const inCmp = cmp.includes(id);
              const stt = row.status(r);
              return (
                <li key={id} class="flex items-center gap-1 pe-3">
                  <button class="row-press flex min-w-0 flex-1 items-center gap-3 py-2.5 ps-4 text-start" onClick={() => navigate(`/player?id=${id}`)}>
                    <TeamTag class="w-11 shrink-0 text-center">{a.team(row.team(r))}</TeamTag>
                    <span class="min-w-0 flex-1">
                      <span class="flex items-center gap-1.5">
                        <span class="truncate font-semibold">
                          <bdi>{row.name(r)}</bdi>
                        </span>
                        {mine.has(id) && <Icon name="star" class="h-3.5 w-3.5 shrink-0 text-warn" fill stroke={0} />}
                        {stt !== 'a' && <span class={`h-2 w-2 shrink-0 rounded-full ${stt === 'd' ? 'bg-warn' : 'bg-bad'}`} />}
                      </span>
                      <span class="flex items-center gap-1.5 text-xs text-mute">
                        <span>{POS_SHORT[row.type(r)]}</span>·<Money v={row.price(r)} />·<span class="ltr">{row.owned(r).toFixed(1)}%</span>
                      </span>
                    </span>
                    <span class="ltr w-14 shrink-0 text-center">
                      <span class="block text-lg font-bold leading-tight">{fmtMetric(v, f.sort)}</span>
                      {f.sort !== 'xp6' && <span class="block text-[11px] text-faint">6ج {r1(sum(xp[id]))}</span>}
                    </span>
                  </button>
                  <button
                    aria-label={inCmp ? 'شيله من المقارنة' : 'ضيفه للمقارنة'}
                    onClick={() => setCmp(toggleCompare(id))}
                    class={`press grid h-9 w-9 shrink-0 place-items-center rounded-full border ${inCmp ? 'border-brand2/50 bg-brand2/15 text-brand2' : 'border-line text-mute'}`}
                  >
                    <Icon name={inCmp ? 'check' : 'swap'} class="h-4 w-4" stroke={2.2} />
                  </button>
                </li>
              );
            })}
          </ul>
          {list.length > limit && (
            <button class="row-press flex min-h-12 w-full items-center justify-center gap-1 border-t border-line text-sm font-semibold text-brand" onClick={() => setLimit(limit + 50)}>
              اعرض أكتر
              <Icon name="down" class="h-4 w-4" />
            </button>
          )}
        </Card>
      )}
      {a.model && <Updated at={a.model.playersAt} offline={a.offline} />}
    </Page>
  );
}
