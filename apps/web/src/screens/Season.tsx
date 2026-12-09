import { useEffect, useMemo, useState } from 'preact/hooks';
import { CHIP_AR, chipCalendar, chipIdeas, SECOND_HALF_FROM, seasonSummary, slimFixture, type EntryHistory, type GwPicks, type SeasonGw } from '@fpl/core';
import { api, cachedGet } from '../api';
import { playerMeta, type PlayerMeta } from '../live';
import type { TeamView } from '../types';
import { Card, ErrorBox, fmt, Name, Note, Skeleton } from '../ui';

interface SeasonResp {
  pending?: boolean;
  teamId: number;
  history: EntryHistory;
  events: { id: number; avg: number; high: number | null }[];
  totalPlayers: number;
  pts: Record<number, Record<number, [number, number]>>;
}

/** بنجيب picks كل جولة من الـ proxy (كاش 10 دقايق)، 4 في نفس الوقت */
async function allPicks(teamId: number, gws: number[]): Promise<Record<number, GwPicks>> {
  const out: Record<number, GwPicks> = {};
  let i = 0;
  const worker = async () => {
    while (i < gws.length) {
      const gw = gws[i++]!;
      try {
        out[gw] = (await cachedGet<GwPicks>(`/api/fpl/entry/${teamId}/event/${gw}/picks/`)).data;
      } catch {
        /* الجولة دي من غير كابتن */
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return out;
}

const W = 340;

/** الترتيب العام جولة بجولة (مقلوب: فوق = أحسن)، مقياس log عشان الفرق بين 100 ألف ومليون يبان */
function RankChart(p: { gws: SeasonGw[]; sel: number | null; onSel: (gw: number) => void }) {
  const pts = p.gws.filter((g) => g.overallRank);
  if (pts.length < 2) return null;
  const H = 150;
  const pad = { l: 8, r: 8, t: 14, b: 18 };
  const logs = pts.map((g) => Math.log10(g.overallRank!));
  const lo = Math.min(...logs);
  const hi = Math.max(...logs);
  const span = hi - lo || 1;
  const x = (i: number) => pad.l + (i / (pts.length - 1)) * (W - pad.l - pad.r);
  const y = (r: number) => pad.t + ((Math.log10(r) - lo) / span) * (H - pad.t - pad.b);
  const line = pts.map((g, i) => `${x(i).toFixed(1)},${y(g.overallRank!).toFixed(1)}`).join(' ');
  const best = pts.reduce((a, g) => (g.overallRank! < a.overallRank! ? g : a));
  const last = pts[pts.length - 1]!;
  const sel = pts.findIndex((g) => g.gw === p.sel);
  const anchor = (px: number) => (px < 40 ? 'start' : px > W - 40 ? 'end' : 'middle');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} class="w-full" role="img" aria-label="الترتيب العام جولة بجولة" dir="ltr">
      <line x1={pad.l} x2={W - pad.r} y1={y(best.overallRank!)} y2={y(best.overallRank!)} stroke="var(--color-line)" stroke-width="1" />
      <polyline points={line} fill="none" stroke="var(--color-brand)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      {sel >= 0 && <line x1={x(sel)} x2={x(sel)} y1={pad.t - 6} y2={H - pad.b} stroke="var(--color-mute)" stroke-width="1" />}
      {pts.map((g, i) => (
        <g key={g.gw} onClick={() => p.onSel(g.gw)} style={{ cursor: 'pointer' }}>
          <rect x={x(i) - (W / pts.length) / 2} y={0} width={W / pts.length} height={H} fill="transparent" />
          {(g === last || g === best || i === sel) && <circle cx={x(i)} cy={y(g.overallRank!)} r={4} fill="var(--color-brand)" stroke="var(--color-card)" stroke-width="2" />}
        </g>
      ))}
      <text x={x(pts.indexOf(best))} y={y(best.overallRank!) - 7} text-anchor={anchor(x(pts.indexOf(best)))} font-size="10" fill="var(--color-ink)">
        {fmt(best.overallRank)}
      </text>
      {last !== best && (
        <text x={x(pts.length - 1)} y={y(last.overallRank!) + 16} text-anchor="end" font-size="10" fill="var(--color-ink)">
          {fmt(last.overallRank)}
        </text>
      )}
      {pts.map((g, i) =>
        i % 2 === 0 || i === pts.length - 1 ? (
          <text key={g.gw} x={x(i)} y={H - 4} text-anchor="middle" font-size="9" fill="var(--color-mute)">
            {g.gw}
          </text>
        ) : null,
      )}
    </svg>
  );
}

/** نقط كل جولة (بعد الخصم) ومتوسط اللعيبة كلهم كخط رمادي */
function PointsChart(p: { gws: SeasonGw[]; sel: number | null; onSel: (gw: number) => void }) {
  const H = 150;
  const pad = { l: 8, r: 8, t: 14, b: 18 };
  const max = Math.max(10, ...p.gws.map((g) => Math.max(g.points - g.hits, g.avg)));
  const band = (W - pad.l - pad.r) / p.gws.length;
  const bw = Math.min(24, band - 2);
  const y = (v: number) => H - pad.b - (Math.max(0, v) / max) * (H - pad.t - pad.b);
  const avgLine = p.gws.map((g, i) => `${(pad.l + band * i + band / 2).toFixed(1)},${y(g.avg).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} class="w-full" role="img" aria-label="نقط كل جولة مقارنة بالمتوسط" dir="ltr">
      <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="var(--color-line)" stroke-width="1" />
      {p.gws.map((g, i) => {
        const v = g.points - g.hits;
        const cx = pad.l + band * i + band / 2;
        const top = y(v);
        const h = H - pad.b - top;
        const r = Math.min(4, h / 2, bw / 2);
        const x0 = cx - bw / 2;
        const path = `M${x0},${H - pad.b} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + bw - r} Q${x0 + bw},${top} ${x0 + bw},${top + r} V${H - pad.b} Z`;
        return (
          <g key={g.gw} onClick={() => p.onSel(g.gw)} style={{ cursor: 'pointer' }}>
            <rect x={cx - band / 2} y={0} width={band} height={H} fill="transparent" />
            <path d={path} fill="var(--color-brand)" opacity={p.sel === null || p.sel === g.gw ? 1 : 0.45} />
            {(i % 2 === 0 || i === p.gws.length - 1) && (
              <text x={cx} y={H - 4} text-anchor="middle" font-size="9" fill="var(--color-mute)">
                {g.gw}
              </text>
            )}
          </g>
        );
      })}
      <polyline points={avgLine} fill="none" stroke="var(--color-mute)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" pointer-events="none" />
      <text x={W - pad.r} y={pad.t - 4} text-anchor="start" direction="rtl" font-size="10" fill="var(--color-mute)">
        ── المتوسط
      </text>
    </svg>
  );
}

const Tile = (p: { label: string; value: string | number; hint?: string }) => (
  <div class="rounded-xl bg-card2 p-2 text-center">
    <div class="text-base font-semibold ltr">{p.value}</div>
    <div class="text-[13px] text-mute">{p.label}</div>
    {p.hint && <div class="text-[12px] text-mute">{p.hint}</div>}
  </div>
);

export function Season() {
  const [tv, setTv] = useState<TeamView | null>(null);
  const [data, setData] = useState<SeasonResp | null>(null);
  const [picks, setPicks] = useState<Record<number, GwPicks> | null>(null);
  const [meta, setMeta] = useState<PlayerMeta | null>(null);
  const [fixtures, setFixtures] = useState<ReturnType<typeof slimFixture>[] | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const t = (await cachedGet<TeamView>('/api/team')).data;
        setTv(t);
        if (!t.team) return;
        const h = (await cachedGet<SeasonResp>('/api/season')).data;
        if (h.pending) return setErr('pending');
        const gws = h.history.current.map((c) => c.event);
        const pk = await allPicks(t.team.teamId, gws);
        const ids = [...new Set(Object.values(pk).flatMap((p) => p.picks.map((x) => x.element)))];
        const full = await api<SeasonResp>('GET', `/api/season?ids=${ids.join(',')}`);
        setPicks(pk);
        setData(full);
      } catch {
        setErr('مش قادر أجيب بيانات الموسم');
      }
    })();
    playerMeta().then(setMeta).catch(() => {});
    cachedGet<Record<string, any>[]>('/api/fpl/fixtures/')
      .then((r) => setFixtures(r.data.map(slimFixture)))
      .catch(() => {});
  }, []);

  const s = useMemo(() => (data && picks ? seasonSummary(data.history, data.events, picks, data.pts) : null), [data, picks]);
  const name = (id: number) => meta?.name(id) ?? `#${id}`;
  const teams = tv?.teams ?? {};
  const team = (id: number) => teams[id] ?? `#${id}`;
  const g = s?.gws.find((x) => x.gw === sel) ?? null;

  const nextGw = tv?.next?.id ?? (s?.gws[s.gws.length - 1]?.gw ?? 0) + 1;
  const cal = useMemo(() => (fixtures && Object.keys(teams).length ? chipCalendar(fixtures, Object.keys(teams).map(Number), nextGw) : []), [fixtures, teams, nextGw]);
  const h2Used = new Set((tv?.team?.chipsUsed ?? []).filter((c) => c.event >= SECOND_HALF_FROM).map((c) => c.name));
  const left = [
    ...(tv?.team?.chipsLeft ?? []).map((c) => ({ ...c, half: c.stopEvent < SECOND_HALF_FROM ? 1 : 2 })),
    ...(nextGw < SECOND_HALF_FROM ? ['wildcard', 'freehit', 'bboost', '3xc'].filter((c) => !h2Used.has(c)).map((name) => ({ name, stopEvent: 38, startEvent: SECOND_HALF_FROM, half: 2 })) : []),
  ];
  const ideas = cal.length ? chipIdeas(cal, left) : [];
  const special = cal.filter((c) => c.doubles.length || c.blanks.length);

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2">
        <h1 class="text-lg font-bold">موسمي</h1>
        {tv?.team && <p class="text-sm text-mute">{tv.team.name}</p>}
      </header>
      {err === 'pending' && <Note>بيانات فريقك لسه بتتحمل على السيرفر.</Note>}
      {err && err !== 'pending' && <ErrorBox>{err}</ErrorBox>}
      {!s && !err && <Skeleton h="h-96" />}

      {s && (
        <>
          <div class="grid grid-cols-3 gap-2">
            <Tile label="النقط" value={fmt(s.total)} />
            <Tile label="الترتيب العام" value={fmt(s.overallRank)} />
            <Tile label="أحسن ترتيب" value={fmt(s.bestRank?.rank)} hint={s.bestRank ? `الجولة ${s.bestRank.gw}` : undefined} />
            <Tile label="فوق المتوسط" value={`${s.aboveAvg}/${s.gws.length}`} hint="جولة" />
            <Tile label="أحسن جولة" value={s.bestGw ? s.bestGw.points - s.bestGw.hits : '-'} hint={s.bestGw ? `الجولة ${s.bestGw.gw}` : undefined} />
            <Tile label="أقل جولة" value={s.worstGw ? s.worstGw.points - s.worstGw.hits : '-'} hint={s.worstGw ? `الجولة ${s.worstGw.gw}` : undefined} />
          </div>

          <Card title="الترتيب العام">
            <RankChart gws={s.gws} sel={sel} onSel={setSel} />
            <p class="text-[13px] text-mute">فوق = أحسن. دوس على أي جولة للتفاصيل.</p>
          </Card>

          <Card title="نقطك كل جولة">
            <PointsChart gws={s.gws} sel={sel} onSel={setSel} />
            <p class="text-[13px] text-mute">العمدان نقطك بعد الخصم، والخط الرمادي متوسط كل اللعيبة.</p>
          </Card>

          {g && (
            <Card title={`الجولة ${g.gw}`} action={<button class="text-sm text-mute" onClick={() => setSel(null)}>×</button>}>
              <ul class="space-y-1 text-sm">
                <li>
                  {g.points - g.hits} نقطة{g.hits ? ` (بعد خصم ${g.hits})` : ''}، والمتوسط {g.avg}
                  {g.chip && <span class="ms-2 rounded-full bg-brand2/15 px-2 text-xs text-brand2">{CHIP_AR[g.chip] ?? g.chip}</span>}
                </li>
                <li>الترتيب العام {fmt(g.overallRank)}، وترتيب الجولة {fmt(g.rank)}</li>
                {g.captain && (
                  <li>
                    الكابتن <Name>{name(g.captain.id)}</Name>: {g.captain.pts} نقطة
                    {g.lost > 0 && g.best && (
                      <span class="text-warn">
                        {' '}
                        (لو <Name>{name(g.best.id)}</Name> كان هيبقى +{g.lost})
                      </span>
                    )}
                  </li>
                )}
                <li>
                  {g.transfers} تبديل، و{g.bench} نقطة على البنش
                </li>
              </ul>
            </Card>
          )}

          <Card title="الكابتن">
            <div class="mb-3 grid grid-cols-3 gap-2">
              <Tile label="نقط الكابتن" value={s.captainPts} />
              <Tile label="ضاعت" value={s.captainLost} hint="لو اخترت الأحسن كل مرة" />
              <Tile label="صح" value={`${s.gws.filter((x) => x.captain && x.lost === 0).length}/${s.gws.filter((x) => x.captain).length}`} hint="جولة" />
            </div>
            <ul class="divide-y divide-line text-sm">
              {[...s.gws]
                .filter((x) => x.lost > 0)
                .sort((a, b) => b.lost - a.lost)
                .slice(0, 5)
                .map((x) => (
                  <li key={x.gw} class="flex items-center justify-between py-1.5">
                    <span>
                      ج{x.gw}: <Name>{name(x.captain?.id ?? 0)}</Name> بدل <Name>{name(x.best!.id)}</Name>
                    </span>
                    <span class="text-warn ltr">-{x.lost}</span>
                  </li>
                ))}
            </ul>
          </Card>

          <div class="grid grid-cols-3 gap-2">
            <Tile label="تبديلات" value={s.transfers} />
            <Tile label="خصم" value={s.hits ? `-${s.hits}` : 0} />
            <Tile label="نقط البنش" value={s.bench} />
          </div>

          {s.chips.length > 0 && (
            <Card title="الشيبس اللي لعبتها">
              <ul class="space-y-1 text-sm">
                {s.chips.map((c) => (
                  <li key={c.name + c.gw}>
                    {CHIP_AR[c.name] ?? c.name}: الجولة {c.gw}، {c.points} نقطة
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      <Card title="تقويم الشيبس لآخر الموسم">
        {!fixtures && <Skeleton h="h-24" />}
        {ideas.length > 0 && (
          <ul class="mb-3 space-y-2 text-sm">
            {ideas.map((i, k) => (
              <li key={k} class="rounded-xl bg-card2 p-2">
                <span class="font-semibold">{CHIP_AR[i.chip] ?? i.chip}</span>
                <span class="text-xs text-mute"> ({left[k]!.half === 1 ? `لحد الجولة ${left[k]!.stopEvent}` : `من الجولة ${SECOND_HALF_FROM}`})</span>
                <div class={i.gw ? 'text-brand' : 'text-mute'}>{i.gw ? `الجولة ${i.gw}: ${i.why}` : i.why}</div>
              </li>
            ))}
          </ul>
        )}
        {fixtures && special.length === 0 && <p class="text-sm text-mute">مفيش دبل ولا بلانك معلن لحد الجولة 38 لسه. FPL بتعلنهم متأخر (بعد قرعة الكاس).</p>}
        {special.length > 0 && (
          <ul class="divide-y divide-line text-sm">
            {special.map((c) => (
              <li key={c.gw} class="py-1.5">
                <span class="font-semibold">الجولة {c.gw}</span>
                {c.doubles.length > 0 && (
                  <div class="text-brand">
                    دبل: <bdi>{c.doubles.map(team).join('، ')}</bdi>
                  </div>
                )}
                {c.blanks.length > 0 && (
                  <div class="text-bad">
                    بلانك: <bdi>{c.blanks.map(team).join('، ')}</bdi>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
