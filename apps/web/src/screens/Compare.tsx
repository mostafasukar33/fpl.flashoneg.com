import type { PlayerRow, PlayerStats } from '@fpl/core';
import { useState } from 'preact/hooks';
import { useAnalysis } from '../brain';
import { POS_EN, price, r1, row, setCompare, sum } from '../analysisUi';
import { navigate, useRoute } from '../router';
import { Card, ErrorBox, Note, Skeleton } from '../ui';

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
    history.replaceState(null, '', `/compare?ids=${next.join(',')}`);
  };

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2">
        <h1 class="text-lg font-bold">مقارنة لعيبة</h1>
        <p class="text-xs text-mute">الأحسن في كل سطر بالأخضر. ضيف لعيبة من صفحة اللعيبة (⇄).</p>
      </header>
      {a.loading && <Skeleton h="h-96" />}
      {a.error && a.error !== 'pending' && <ErrorBox>{a.error}</ErrorBox>}
      {!a.loading && rows.length < 2 && (
        <Note>
          اختار لاعبين أو تلاتة من{' '}
          <button class="text-brand2 underline" onClick={() => navigate('/players')}>
            كل اللعيبة
          </button>
          .
        </Note>
      )}
      {rows.length >= 1 && (
        <Card class="!p-2">
          <table class="w-full table-fixed text-center text-sm">
            <thead>
              <tr>
                <th class="w-[34%]" />
                {rows.map((r) => (
                  <th key={row.id(r)} class="px-1 align-top">
                    <button class="block w-full truncate font-semibold" onClick={() => navigate(`/player?id=${row.id(r)}`)}>
                      <bdi>{row.name(r)}</bdi>
                    </button>
                    <span class="block text-[13px] font-normal text-mute ltr">
                      {a.team(row.team(r))} · {POS_EN[row.type(r)]}
                    </span>
                    <button class="text-[13px] font-normal text-bad" onClick={() => remove(row.id(r))}>
                      شيل
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const vals = rows.map((r) => l.get(r, a.stats.get(row.id(r)), a.result?.xp[row.id(r)] ?? []));
                const nums = vals.filter((v): v is number => v !== null);
                const best = l.info || nums.length < 2 ? null : l.low ? Math.min(...nums) : Math.max(...nums);
                const tie = best !== null && nums.filter((v) => v === best).length === nums.length;
                return (
                  <tr key={l.label} class="border-t border-line">
                    <td class="py-1.5 text-start text-xs text-mute">{l.label}</td>
                    {vals.map((v, i) => (
                      <td key={i} class={`ltr ${v !== null && v === best && !tie ? 'font-semibold text-brand' : ''}`}>
                        {v === null ? '-' : l.fmt ? l.fmt(v) : v}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </main>
  );
}
