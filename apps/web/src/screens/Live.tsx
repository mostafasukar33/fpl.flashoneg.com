import { useEffect, useState } from 'preact/hooks';
import { CHIP_AR, provisionalBonus, teamLive, type LivePlayer, type TeamLivePlayer } from '@fpl/core';
import { cachedGet } from '../api';
import { STATE_AR, useLive } from '../live';
import { navigate } from '../router';
import type { TeamView } from '../types';
import { Card, ErrorBox, Name, Note, Skeleton, Updated } from '../ui';

const POS = ['', 'حارس', 'دفاع', 'وسط', 'هجوم'];

function Events(p: { l: LivePlayer | undefined }) {
  const e = p.l?.events;
  if (!e) return null;
  const out: string[] = [];
  if (e.goals) out.push('⚽'.repeat(Math.min(e.goals, 4)));
  if (e.assists) out.push('🅰️'.repeat(Math.min(e.assists, 4)));
  if (e.pensSaved) out.push('🧤');
  if (e.og) out.push('😬');
  if (e.pensMissed) out.push('❌');
  if (e.yellow) out.push('🟨');
  if (e.red) out.push('🟥');
  if (e.cs && p.l!.minutes >= 60) out.push('🧱');
  return out.length ? <span class="text-xs">{out.join(' ')}</span> : null;
}

function Row(p: { x: TeamLivePlayer; l: LivePlayer | undefined; name: string; team: string }) {
  const { x, l } = p;
  const pts = x.points * Math.max(1, x.mult);
  const tone = x.state === 'live' ? 'text-brand' : x.state === 'pending' ? 'text-mute' : '';
  return (
    <li class={`flex min-h-12 items-center justify-between gap-2 px-3 py-1.5 ${x.mult === 0 ? 'opacity-60' : ''}`}>
      <span class="min-w-0">
        <span class="flex items-center gap-1.5">
          {x.captain && x.mult >= 2 && <span class="rounded bg-brand px-1 text-[10px] font-bold text-bg">{x.mult === 3 ? 'TC' : 'C'}</span>}
          {x.vice && x.mult >= 2 && <span class="rounded bg-brand px-1 text-[10px] font-bold text-bg">C</span>}
          {x.captain && x.mult < 2 && <span class="rounded border border-line px-1 text-[10px] text-mute">C</span>}
          {x.subIn && <span class="text-xs text-brand">⬆️</span>}
          {x.subOut && <span class="text-xs text-bad">⬇️</span>}
          <span class="truncate text-sm">
            <Name>{p.name}</Name>
          </span>
          <Events l={l} />
        </span>
        <span class={`block text-xs ${tone}`}>
          {p.team} · {STATE_AR[x.state]}
          {l && l.minutes > 0 ? ` · ${l.minutes}'` : ''}
          {l?.provisional ? ` · ⭐ +${l.provisional} مبدئي` : ''}
          {l && x.state === 'live' ? ` · BPS ${l.bps}` : ''}
        </span>
      </span>
      <span class={`shrink-0 text-lg font-bold ${x.mult === 0 ? 'text-mute' : ''}`}>{pts}</span>
    </li>
  );
}

export function Live() {
  const [tv, setTv] = useState<TeamView | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    cachedGet<TeamView>('/api/team')
      .then((r) => setTv(r.data))
      .catch(() => setErr('مش قادر أجيب فريقك'));
  }, []);
  const team = tv?.team;
  const gw = team?.event ?? null;
  const lv = useLive(gw);

  if (!team || !lv.ctx || !lv.meta)
    return (
      <main class="pt-safe space-y-3 px-4">
        <h1 class="mt-2 text-lg font-bold">لايف</h1>
        {err || lv.error ? <ErrorBox>{err || lv.error}</ErrorBox> : <Skeleton h="h-72" />}
      </main>
    );

  const { ctx, meta } = lv;
  const picks = team.squad.map((p) => ({ element: p.id, position: p.position, is_captain: p.isCaptain, is_vice_captain: p.isVice }));
  const r = teamLive(picks, team.activeChip, ctx, meta.type);
  const sn = (t: number) => tv?.teams[String(t)] ?? '';
  const xi = r.players.filter((p) => p.position <= 11);
  const bench = r.players.filter((p) => p.position > 11);
  const shownXi = xi.map((p) => r.players.find((x) => x.id === (r.autoSubs.find((s) => s.out === p.id)?.in ?? p.id))!);
  const left = r.toPlay + r.playing;

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2 flex items-start justify-between">
        <div>
          <h1 class="text-lg font-bold">لايف الجولة {gw}</h1>
          <Updated at={lv.at} />
        </div>
        <button onClick={lv.refresh} class="min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 text-sm text-mute" aria-label="تحديث">
          ↻
        </button>
      </header>

      <Card>
        <div class="text-center">
          <div class="text-5xl font-bold">{r.total}</div>
          <p class="mt-1 text-sm text-mute">
            {ctx.final ? 'نهائي ✓' : r.provisional ? `منهم ${r.provisional} بونص مبدئي` : 'نقطك لحد دلوقتي'}
            {team.activeChip ? ` · ${CHIP_AR[team.activeChip] ?? team.activeChip}` : ''}
          </p>
          <p class="mt-1 text-sm">{left ? `فاضل ${left} ${left === 1 ? 'لاعب' : 'لعيبة'} في التشكيلة` : 'كل لعيبتك خلصوا'} · البنش {r.bench}</p>
        </div>
        {r.autoSubs.length > 0 && (
          <p class="mt-2 text-center text-xs text-mute">
            🔁 {r.autoSubs.map((s) => `${meta.name(s.in)} مكان ${meta.name(s.out)}`).join('، ')}
          </p>
        )}
        <button class="mt-3 min-h-11 w-full rounded-xl border border-line bg-card2 text-sm" onClick={() => navigate('/league')}>
          ترتيبك اللايف في الدوري ←
        </button>
      </Card>

      <Card title="التشكيلة">
        {[1, 2, 3, 4].map((t) => {
          const rows = shownXi.filter((p) => meta.type(p.id) === t);
          if (!rows.length) return null;
          return (
            <div key={t} class="mb-2">
              <div class="mb-1 text-xs text-mute">{POS[t]}</div>
              <ul class="divide-y divide-line rounded-xl border border-line">
                {rows.map((x) => (
                  <Row key={x.id} x={x} l={ctx.players.get(x.id)} name={meta.name(x.id)} team={sn(meta.team.get(x.id) ?? 0)} />
                ))}
              </ul>
            </div>
          );
        })}
        <div class="mt-3 mb-1 text-xs text-mute">البنش</div>
        <ul class="divide-y divide-line rounded-xl border border-line">
          {bench
            .map((p) => r.players.find((x) => x.id === (r.autoSubs.find((s) => s.in === p.id)?.out ?? p.id))!)
            .map((x) => (
              <Row key={x.id} x={x} l={ctx.players.get(x.id)} name={meta.name(x.id)} team={sn(meta.team.get(x.id) ?? 0)} />
            ))}
        </ul>
      </Card>

      <Card title="الماتشات">
        <ul class="divide-y divide-line">
          {[...ctx.fixtures]
            .sort((a, b) => (a.kickoff_time ?? '').localeCompare(b.kickoff_time ?? ''))
            .map((f) => {
              const bps = f.stats.find((s) => s.identifier === 'bps');
              const bonus = f.stats.find((s) => s.identifier === 'bonus');
              const top = bonus && bonus.h.length + bonus.a.length ? [...bonus.h, ...bonus.a].sort((a, b) => b.value - a.value) : bps ? [...provisionalBonus([...bps.h, ...bps.a])].map(([element, value]) => ({ element, value })) : [];
              const st = f.finished || f.finished_provisional ? 'خلص' : f.started ? `${f.minutes}'` : f.kickoff_time ? new Date(f.kickoff_time).toLocaleTimeString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '-';
              return (
                <li key={f.id} class="py-2">
                  <div class="ltr flex items-center justify-between text-sm">
                    <span class="w-12">{sn(f.team_h)}</span>
                    <span class="ltr font-bold">{f.started ? `${f.team_h_score ?? 0} - ${f.team_a_score ?? 0}` : 'v'}</span>
                    <span class="w-12 text-right">{sn(f.team_a)}</span>
                  </div>
                  <div class="flex justify-between text-xs text-mute">
                    <span class={f.started && !f.finished_provisional ? 'text-brand' : ''}>{st}</span>
                    {top.length > 0 && (
                      <span>
                        ⭐ {top.slice(0, 4).map((x) => `${meta.name(x.element)} ${x.value}`).join(' · ')}
                        {bonus && bonus.h.length + bonus.a.length ? '' : ' (مبدئي)'}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
        </ul>
      </Card>
      {!lv.running && !ctx.final && <Note>مفيش ماتشات شغالة دلوقتي. الصفحة بتتحدث لوحدها كل دقيقة وقت الماتشات.</Note>}
    </main>
  );
}
