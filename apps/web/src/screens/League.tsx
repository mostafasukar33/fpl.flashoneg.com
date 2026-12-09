import { useEffect, useMemo, useState } from 'preact/hooks';
import { CHIP_AR, leagueInsight, leagueLive, unpackPicks, type PickRow, type Rival } from '@fpl/core';
import { api, cachedGet } from '../api';
import { useLive } from '../live';
import { navigate, useRoute } from '../router';
import type { TeamView } from '../types';
import { Card, ErrorBox, Name, Note, Skeleton, Updated } from '../ui';

interface LeagueResp {
  gw: number;
  league: { id: number; name: string; size: number | null };
  ready: boolean;
  done: boolean;
  rivals: (Omit<Rival, 'picks'> & { picks: PickRow[] })[];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const CHIP_SHORT: Record<string, string> = { wildcard: 'WC', freehit: 'FH', bboost: 'BB', '3xc': 'TC' };

export function League() {
  const { search } = useRoute();
  const [tv, setTv] = useState<TeamView | null>(null);
  const [data, setData] = useState<LeagueResp | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    cachedGet<TeamView>('/api/team')
      .then((r) => setTv(r.data))
      .catch(() => setErr('مش قادر أجيب فريقك'));
  }, []);
  const team = tv?.team;
  const leagues = (team?.leagues ?? []).filter((l) => (tv?.followed?.length ? tv.followed.includes(l.id) : (l.size ?? 0) <= 100));
  const id = Number(new URLSearchParams(search).get('id')) || leagues[0]?.id || null;

  useEffect(() => {
    if (!id) return;
    setData(null);
    api<LeagueResp>('GET', `/api/league?id=${id}`)
      .then(setData)
      .catch(() => setErr('مش قادر أجيب الدوري'));
  }, [id]);

  const lv = useLive(data?.ready ? data.gw : null);
  const rivals = useMemo<Rival[]>(() => (data?.rivals ?? []).map((r) => ({ ...r, picks: unpackPicks(r.picks) })), [data]);
  const table = useMemo(() => (lv.ctx && lv.meta && rivals.length ? leagueLive(rivals, lv.ctx, lv.meta.type) : []), [lv.ctx, lv.meta, rivals]);
  const me = rivals.find((r) => r.entry === team?.teamId) ?? null;
  const ins = useMemo(() => (rivals.length && data ? leagueInsight(rivals.filter((r) => r.entry !== team?.teamId), me, data.gw) : null), [rivals, data, me, team]);
  const name = lv.meta?.name ?? ((x: number) => `#${x}`);

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2">
        <h1 class="text-lg font-bold">الدوري لايف</h1>
        {data?.ready && <Updated at={lv.at} />}
      </header>

      {leagues.length > 1 && (
        <div class="flex gap-1.5 overflow-x-auto pb-1">
          {leagues.map((l) => (
            <button
              key={l.id}
              onClick={() => navigate(`/league?id=${l.id}`, true)}
              class={`min-h-11 shrink-0 rounded-xl border px-3 text-sm ${l.id === id ? 'border-brand bg-brand/15 text-brand' : 'border-line bg-card'}`}
            >
              <Name>{l.name}</Name>
            </button>
          ))}
        </div>
      )}

      {err && <ErrorBox>{err}</ErrorBox>}
      {!team && !err && <Skeleton h="h-72" />}
      {team && !leagues.length && <Note>مفيش دوريات متابَعة. اختارها من الإعدادات.</Note>}
      {data && !data.ready && <Note>تشكيلات المنافسين بتتحمل بعد الديدلاين بحوالي 45 دقيقة، على دفعات. ارجع بعد شوية.</Note>}
      {data?.ready && !table.length && <Skeleton h="h-72" />}

      {table.length > 0 && (
        <Card title={`${data!.league.name} · الجولة ${data!.gw}`}>
          {(() => {
            const m = table.find((x) => x.entry === team?.teamId);
            if (!m) return null;
            const d = m.startRank - m.rank;
            return (
              <p class="mb-3 rounded-xl bg-brand/10 p-2.5 text-center text-sm">
                انت <b>{m.rank}</b> من {table.length}
                {d !== 0 && <span class={d > 0 ? 'text-brand' : 'text-bad'}> ({d > 0 ? '⬆️' : '⬇️'} {Math.abs(d)} من الديدلاين)</span>} · الجولة <b>{m.gwPoints}</b>
                {table[0] && table[0].entry !== m.entry ? ` · ورا الأول بـ ${table[0].total - m.total}` : ' · انت الأول 🏆'}
              </p>
            );
          })()}
          <table class="w-full text-sm">
            <thead class="text-xs text-mute">
              <tr>
                <th class="w-10 text-start font-normal">#</th>
                <th class="text-start font-normal">الفريق</th>
                <th class="font-normal">الجولة</th>
                <th class="font-normal">المجموع</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-line">
              {table.map((r) => {
                const mine = r.entry === team?.teamId;
                const d = r.startRank - r.rank;
                return (
                  <>
                    <tr key={r.entry} class={`cursor-pointer ${mine ? 'bg-brand/10' : ''}`} onClick={() => setOpen(open === r.entry ? null : r.entry)}>
                      <td class="py-2">
                        {r.rank}
                        {d !== 0 && <span class={`ms-0.5 text-[10px] ${d > 0 ? 'text-brand' : 'text-bad'}`}>{d > 0 ? '▲' : '▼'}{Math.abs(d)}</span>}
                      </td>
                      <td class="min-w-0 py-2">
                        <div class="truncate font-medium">
                          <Name>{r.name}</Name>
                          {r.chip && <span class="ms-1 rounded bg-card2 px-1 text-[10px] text-brand">{CHIP_SHORT[r.chip] ?? r.chip}</span>}
                        </div>
                        <div class="truncate text-xs text-mute">
                          🧢 <Name>{r.captain ? name(r.captain) : '-'}</Name>
                          {r.toPlay ? ` · فاضل ${r.toPlay}` : ''}
                          {r.hits ? ` · -${r.hits}` : ''}
                        </div>
                      </td>
                      <td class="text-center font-bold">{r.gwPoints}</td>
                      <td class="text-center">{r.total}</td>
                    </tr>
                    {open === r.entry && (
                      <tr key={`${r.entry}-x`}>
                        <td colSpan={4} class="pb-3">
                          <Compare rival={r.live.players} mine={table.find((x) => x.entry === team?.teamId)?.live.players ?? []} name={name} />
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
            </tbody>
          </table>
          <p class="mt-2 text-xs text-mute">دوس على أي فريق عشان تشوف تشكيلته قدام تشكيلتك. الترتيب بقاعدة FPL: المجموع، وبعده الأقل تبديلات.</p>
        </Card>
      )}

      {ins && (
        <>
          <Card title="الكباتن في الدوري">
            <ul class="space-y-1.5">
              {ins.captains.slice(0, 5).map((c) => (
                <li key={c.id} class="flex items-center gap-2 text-sm">
                  <span class="w-28 truncate">
                    <Name>{name(c.id)}</Name>
                  </span>
                  <div class="h-2 flex-1 rounded-full bg-line">
                    <div class="h-2 rounded-full bg-brand" style={{ width: pct(c.pct) }} />
                  </div>
                  <span class="w-10 text-end text-xs">{pct(c.pct)}</span>
                </li>
              ))}
            </ul>
            {ins.chips.length > 0 && <p class="mt-2 text-xs text-mute">🎟️ الشيبس الجولة دي: {ins.chips.map((c) => `${CHIP_AR[c.chip] ?? c.chip} ×${c.n}`).join('، ')}</p>}
          </Card>

          <Card title="الـ EO قدام فريقك">
            {ins.threats.length > 0 && (
              <>
                <h3 class="mb-1 text-sm font-semibold">⚠️ عندهم ومش عندك</h3>
                <p class="mb-2 text-xs text-mute">لو جابوا نقط، انت بتخسر مكان.</p>
                <ul class="mb-3 flex flex-wrap gap-2">
                  {ins.threats.map((t) => (
                    <li key={t.id} class="rounded-full bg-card2 px-3 py-1 text-sm">
                      <Name>{name(t.id)}</Name> <span class="text-xs text-mute">{pct(t.eo)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {ins.differentials.length > 0 && (
              <>
                <h3 class="mb-1 text-sm font-semibold">💎 عندك وقليل عندهم</h3>
                <p class="mb-2 text-xs text-mute">لو جابوا نقط، انت بتطلع.</p>
                <ul class="flex flex-wrap gap-2">
                  {ins.differentials.map((t) => (
                    <li key={t.id} class="rounded-full bg-brand/15 px-3 py-1 text-sm text-brand">
                      <Name>{name(t.id)}</Name> <span class="text-xs">{pct(t.eo)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>

          <Card title="الشيبس اللي لسه مع منافسينك">
            <ul class="divide-y divide-line text-sm">
              {ins.chipsLeft
                .filter((c) => c.chips.length)
                .map((c) => (
                  <li key={c.entry} class="flex justify-between gap-2 py-1.5">
                    <span class="truncate">
                      <Name>{c.name}</Name>
                    </span>
                    <span class="shrink-0 text-xs">{c.chips.map((x) => CHIP_SHORT[x]).join(' ')}</span>
                  </li>
                ))}
            </ul>
            <p class="mt-2 text-xs text-mute">WC وايلد كارد · FH فري هيت · BB بنش بوست · TC تريبل كابتن. شيبس النص الأول بتضيع بعد الجولة 19.</p>
          </Card>
        </>
      )}
    </main>
  );
}

function Compare(p: { rival: { id: number; mult: number; points: number }[]; mine: { id: number; mult: number }[]; name: (id: number) => string }) {
  const mineIds = new Set(p.mine.filter((x) => x.mult > 0).map((x) => x.id));
  const xi = p.rival.filter((x) => x.mult > 0);
  return (
    <div class="rounded-xl border border-line p-2">
      <ul class="flex flex-wrap gap-1.5">
        {xi.map((x) => (
          <li key={x.id} class={`rounded-lg px-2 py-1 text-xs ${mineIds.has(x.id) ? 'bg-card2 text-mute' : 'bg-bad/15'}`}>
            <Name>{p.name(x.id)}</Name> {x.points * x.mult}
            {x.mult >= 2 ? ' ©' : ''}
          </li>
        ))}
      </ul>
      <p class="mt-1.5 text-[11px] text-mute">الأحمر = مش عندك. الرمادي = عندكم انتو الاتنين.</p>
    </div>
  );
}
