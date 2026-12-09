import type { PlayerRow, PlayerStats } from '@fpl/core';
import { useState } from 'preact/hooks';
import { useAnalysis } from '../brain';
import { POS_EN, price, r1, row, setCompare, sum } from '../analysisUi';
import { navigate, useRoute } from '../router';
import { Btn, Card, Empty, ErrorBox, Icon, Page, PageHeader, Skeleton, TeamTag } from '../ui';

interface Line {
  label: string;
  get: (r: PlayerRow, s: PlayerStats | undefined, xp: number[]) => number | null;
  fmt?: (x: number) => string;
  /** الأقل أحسن (السعر مثلًا) */
  low?: boolean;
  /** مفيش "أحسن" (معلومة بس) */
  info?: boolean;
}

export function Compare() {
  const { search } = useRoute();
  const a = useAnalysis();
  const [ids, setIds] = useState(() =>
    (new URLSearchParams(search).get('ids') ?? '')
      .split(',')
      .map(Number)
      .filter((x) => Number.isInteger(x) && x > 0)
      .slice(0, 3),
  );
  const rows = ids.map((id) => a.model?.players.find((r) => row.id(r) === id)).filter((r): r is PlayerRow => !!r);
  const gws = a.result?.gws ?? [];
  const per90 = (x: number, s?: PlayerStats) => (s && s.minutes > 0 ? (x / s.minutes) * 90 : 0);

  const lines: Line[] = [
    { label: 'السعر', get: (r) => row.price(r), fmt: price, low: true },
    { label: 'الملكية %', get: (r) => row.owned(r), fmt: (x) => x.toFixed(1), info: true },
    { label: 'متوقع 6 جولات', get: (_r, _s, xp) => sum(xp), fmt: r1 },
    ...gws.map<Line>((g, i) => ({ label: `متوقع ج${g}`, get: (_r, _s, xp) => xp[i] ?? 0, fmt: r1 })),
    { label: 'متوقع لكل مليون', get: (r, _s, xp) => sum(xp) / (row.price(r) / 10), fmt: (x) => x.toFixed(2) },
    { label: 'نقط الموسم', get: (r) => row.points(r) },
    { label: 'لكل ماتش', get: (_r, s) => s?.ppg ?? 0, fmt: (x) => x.toFixed(1) },
    { label: 'الفورمة', get: (r) => row.form(r), fmt: (x) => x.toFixed(1) },
    { label: 'دقايق', get: (_r, s) => s?.minutes ?? 0 },
    { label: 'أهداف', get: (_r, s) => s?.goals ?? 0 },
    { label: 'أسيست', get: (_r, s) => s?.assists ?? 0 },
    { label: 'xGI لكل 90', get: (_r, s) => per90((s?.xg ?? 0) + (s?.xa ?? 0), s), fmt: (x) => x.toFixed(2) },
    { label: 'كلين شيت', get: (_r, s) => s?.cs ?? 0 },
    { label: 'بونص', get: (_r, s) => s?.bonus ?? 0 },
    { label: 'دفاع/90 (DC)', get: (_r, s) => s?.dc90 ?? 0, fmt: (x) => x.toFixed(1) },
    { label: 'ترتيب البلنتيات', get: (_r, s) => s?.penOrder ?? null, fmt: (x) => `#${x}`, low: true },
    { label: 'صافي الشرا الجولة دي', get: (_r, s) => (s ? s.transfersIn - s.transfersOut : 0), fmt: (x) => x.toLocaleString('en-US'), info: true },
  ];

  const remove = (id: number) => {
    const next = ids.filter((x) => x !== id);
    setIds(next);
    setCompare(next);
    history.replaceState(history.state, '', `/compare?ids=${next.join(',')}`);
  };

  return (
    <Page>
      <PageHeader title="مقارنة لعيبة" sub="الأحسن في كل سطر بالأخضر" back="/players" />
      {a.loading && <Skeleton h="h-96" />}
      {a.error && a.error !== 'pending' && <ErrorBox>{a.error}</ErrorBox>}
      {!a.loading && rows.length < 2 && (
        <Card>
          <Empty icon="swap" title="اختار لاعبين أو تلاتة" sub="من صفحة كل اللعيبة، دوس على زرار المقارنة جنب أي لاعب." />
          <Btn kind="soft" icon="users" class="w-full" onClick={() => navigate('/players')}>
            كل اللعيبة
          </Btn>
        </Card>
      )}
      {rows.length >= 1 && (
        <Card flush>
          <table class="w-full table-fixed text-center text-sm">
            <thead>
              <tr class="border-b border-line bg-card2">
                <th class="w-[34%]" />
                {rows.map((r) => (
                  <th key={row.id(r)} class="px-1 pb-2 pt-3 align-top">
                    <div class="relative">
                      <button type="button" class="press block w-full truncate px-4 font-bold" onClick={() => navigate(`/player?id=${row.id(r)}`)}>
                        <bdi>{row.name(r)}</bdi>
                      </button>
                      <button
                        type="button"
                        aria-label={`شيل ${row.name(r)}`}
                        onClick={() => remove(row.id(r))}
                        class="press absolute -top-1 end-0 grid h-6 w-6 place-items-center rounded-full bg-card text-mute ring-1 ring-line"
                      >
                        <Icon name="x" class="h-3.5 w-3.5" stroke={2.4} />
                      </button>
                    </div>
                    <span class="mt-1 flex items-center justify-center gap-1 text-xs font-normal text-mute">
                      <TeamTag>{a.team(row.team(r))}</TeamTag>
                      <span class="ltr">{POS_EN[row.type(r)]}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody class="divide-y divide-line">
              {lines.map((l) => {
                const vals = rows.map((r) => l.get(r, a.stats.get(row.id(r)), a.result?.xp[row.id(r)] ?? []));
                const nums = vals.filter((v): v is number => v !== null);
                const best = l.info || nums.length < 2 ? null : l.low ? Math.min(...nums) : Math.max(...nums);
                const tie = best !== null && nums.filter((v) => v === best).length === nums.length;
                return (
                  <tr key={l.label}>
                    <td class="py-2 ps-3 text-start text-xs text-mute">{l.label}</td>
                    {vals.map((v, i) => {
                      const win = v !== null && v === best && !tie;
                      return (
                        <td key={i} class="px-1 py-1">
                          <span class={`ltr inline-block min-w-12 rounded-lg px-1.5 py-0.5 ${win ? 'bg-brand/12 font-bold text-brand' : ''}`}>{v === null ? '-' : l.fmt ? l.fmt(v) : v}</span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </Page>
  );
}
