import { useEffect, useState } from 'preact/hooks';
import { CHIP_AR, money, planLine, reviewLine, type PlanReview, POS_AR, STATUS_AR, translateNews, type LedgerSummary, type PlanSummary, type PlayerSlim, type SquadPlayer, type TeamIssue } from '@fpl/core';
import { ApiError, cachedGet, peekCache, setToken, type Cached } from '../api';
import { lastRatingSummary, recordedKey, useRating, type RatingSummary } from '../brain';
import type { TeamSummary } from '@fpl/core';
import { ratingBand, WEAK_LABEL } from '@fpl/core';
import { navigate } from '../router';
import type { TeamView } from '../types';
import { cairo, Card, ErrorBox, fmt, Name, Skeleton, Updated } from '../ui';

function PlanCard() {
  const [p, setP] = useState<PlanSummary | null>(null);
  useEffect(() => {
    cachedGet<{ server?: PlanSummary; device?: PlanSummary | null }>('/api/plan')
      .then((r) => {
        const s = r.data.server;
        const d = r.data.device;
        setP(d && s && d.gw === s.gw ? d : s ?? null);
      })
      .catch(() => {});
  }, []);
  if (!p) return null;
  return (
    <Card title={`خطة الجولة ${p.gw}`} action={<button class="min-h-11 px-1 text-sm text-brand" onClick={() => navigate('/plan')}>التفاصيل ←</button>}>
      <p class="text-sm">{planLine(p)}</p>
      <p class="mt-1 text-sm">
        🧢 الكابتن: <Name>{p.captain.name ?? ''}</Name> ({p.captain.xp}) · النايب <Name>{p.vice.name ?? ''}</Name>
      </p>
      <p class="mt-1 text-xs text-mute">
        المتوقع الجولة دي {p.nextPoints} نقطة{p.source === 'device' ? ' · الخطة اللي اخترتها' : ''}
      </p>
    </Card>
  );
}

/** بيحسب التقييم في الخلفية (الـ worker) لو آخر حساب أقدم من بيانات فريقك، ويحدّث الكارت */
function RatingRefresh(p: { onDone: () => void }) {
  const st = useRating(null);
  useEffect(() => {
    if (st.result) p.onDone();
  }, [st.result]);
  return null;
}

const BAND_TEXT = { great: 'text-brand', good: 'text-brand2', ok: 'text-warn', poor: 'text-bad' } as const;

/** كارت التقييم: الرقم، وأكبر نقطة ضعف، ولينك للشاشة */
function RatingCard(p: { team: TeamSummary }) {
  const [s, setS] = useState<RatingSummary | null>(() => lastRatingSummary());
  const rec = recordedKey(p.team);
  const stale = !s || s.at < Date.parse(p.team.builtAt) || (s.rec ?? '') !== rec;
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (!stale) return;
    // بعد ما الرئيسية تفتح بشوية، عشان متتقلش
    const t = setTimeout(() => setGo(true), 2500);
    return () => clearTimeout(t);
  }, [stale]);
  return (
    <Card title="تقييم الفريق" action={<button class="min-h-11 px-1 text-sm text-brand" onClick={() => navigate('/rating')}>التفاصيل ←</button>}>
      {go && stale && <RatingRefresh onDone={() => setS(lastRatingSummary())} />}
      {s ? (
        <div class="flex items-center gap-3">
          <div class={`text-3xl font-bold ${BAND_TEXT[ratingBand(s.score)]}`}>{s.score}<span class="text-sm text-mute">/100</span></div>
          <div class="min-w-0 flex-1 text-sm">
            {s.typicalDiff !== null && <p>{s.typicalDiff >= 0 ? `أحسن من الفريق المتوسط بـ ${s.typicalDiff}` : `أقل من الفريق المتوسط بـ ${-s.typicalDiff}`} نقطة</p>}
            {s.weak && (
              <p class="truncate text-mute">
                أكبر نقطة ضعف: <Name>{s.weak.name}</Name> ({WEAK_LABEL[s.weak.reason as keyof typeof WEAK_LABEL] ?? ''})
              </p>
            )}
            {!s.exact && <p class="text-xs text-warn">تقريبي</p>}
            {rec && <p class="text-xs text-mute">محسوب على تبديلاتك المسجلة ({rec.split(',').length})</p>}
          </div>
        </div>
      ) : (
        <p class="text-sm text-mute">بنحسب تقييم فريقك على موبايلك…</p>
      )}
    </Card>
  );
}

/** رقم "الأبلكيشن كسّبك/خسّرك كام" من سجل القرارات (بيظهر بعد أول جولة تخلص) */
function LedgerCard() {
  const [s, setS] = useState<LedgerSummary | null>(null);
  useEffect(() => {
    cachedGet<{ summary?: LedgerSummary }>('/api/ledger')
      .then((r) => setS(r.data.summary ?? null))
      .catch(() => {});
  }, []);
  if (!s || !s.gws) return null;
  const d = s.delta;
  const head = d > 0 ? `الخطة كانت هتكسبك +${d} نقطة زيادة` : d < 0 ? `قراراتك سبقت الخطة بـ ${-d} نقطة` : 'قراراتك والخطة جابوا نفس النقط';
  return (
    <Card title="سجل القرارات" action={<button class="min-h-11 px-1 text-sm text-brand" onClick={() => navigate('/ledger')}>التفاصيل ←</button>}>
      <p class={`font-semibold ${d > 0 ? 'text-warn' : d < 0 ? 'text-brand' : ''}`}>{head}</p>
      <p class="mt-1 text-sm text-mute">
        في {s.gws} جولة · اللي نفّذته من تبديلاتنا كسّبك{' '}
        <bdi class="ltr">
          {s.followedGain > 0 ? '+' : ''}
          {s.followedGain}
        </bdi>
      </p>
    </Card>
  );
}

function ReviewCard(p: { r: PlanReview }) {
  const r = p.r;
  return (
    <Card title={`مراجعة الجولة ${r.gw}`} action={<button class="min-h-11 px-1 text-sm text-brand" onClick={() => navigate('/live')}>لايف ←</button>}>
      <p class="text-sm">{reviewLine(r)}</p>
      {!r.followed && (
        <ul class="mt-2 space-y-1 text-sm">
          {r.moves.map((m) => (
            <li key={m.in}>
              {m.done ? '✅' : '⬜'} <bdi>{m.inName}</bdi> مكان <bdi>{m.outName}</bdi>
            </li>
          ))}
          {r.extra.map((x) => (
            <li key={x.in}>➕ <bdi>{x.name}</bdi> (برّه الخطة)</li>
          ))}
          <li>
            {r.captain.ok ? '✅' : '⚠️'} الكابتن <bdi>{r.captain.actualName ?? '-'}</bdi>
            {!r.captain.ok && <> (الخطة: <bdi>{r.captain.plannedName}</bdi>)</>}
          </li>
        </ul>
      )}
    </Card>
  );
}

function useCountdown(target: number | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!target) return null;
  const s = Math.max(0, Math.floor((target - now) / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60, total: s };
}

function Countdown(p: { gw: number; at: string }) {
  const at = Date.parse(p.at);
  const c = useCountdown(at)!;
  const urgent = c.total < 6 * 3600;
  const cells: [number, string][] = [
    [c.d, 'يوم'],
    [c.h, 'ساعة'],
    [c.m, 'دقيقة'],
    [c.s, 'ثانية'],
  ];
  return (
    <section class={`rounded-2xl border p-4 ${urgent ? 'border-warn/50 bg-warn/10' : 'border-line bg-gradient-to-bl from-brand/15 to-brand2/5'}`}>
      <div class="flex items-baseline justify-between">
        <h2 class="font-semibold">ديدلاين الجولة {p.gw}</h2>
        <span class="text-sm text-mute">{cairo(at)}</span>
      </div>
      <div class="mt-3 grid grid-cols-4 gap-2 text-center">
        {cells.map(([v, l]) => (
          <div key={l} class="rounded-xl bg-bg/60 py-2">
            <div class={`text-2xl font-bold ${urgent ? 'text-warn' : ''}`}>{String(v).padStart(2, '0')}</div>
            <div class="text-[13px] text-mute">{l}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

const LEVEL: Record<TeamIssue['level'], string> = {
  high: 'border-bad/40 bg-bad/10',
  medium: 'border-warn/40 bg-warn/10',
  low: 'border-line bg-card2',
};
const ICON: Record<TeamIssue['kind'], string> = {
  doubt: '🚑',
  suspended: '🟥',
  suspension_risk: '🟨',
  unavailable_gw: '🚫',
  price_down: '🔻',
  chip_expiring: '🎟️',
  risk: '⚠️',
};

function Stat(p: { label: string; value: string; sub?: string; tone?: 'up' | 'down' }) {
  return (
    <div class="rounded-xl bg-card2 p-3">
      <div class="text-xs text-mute">{p.label}</div>
      <div class="mt-0.5 text-lg font-bold">{p.value}</div>
      {p.sub && <div class={`text-xs ${p.tone === 'up' ? 'text-brand' : p.tone === 'down' ? 'text-bad' : 'text-mute'}`}>{p.sub}</div>}
    </div>
  );
}

function statusChip(p: PlayerSlim | undefined) {
  if (!p) return null;
  const chance = p.chance_of_playing_next_round;
  if (p.status === 'a' && (chance === null || chance === 100)) return <span class="rounded-full bg-brand/15 px-2 text-[13px] text-brand">متاح</span>;
  const tone = p.status === 'd' && (chance ?? 0) >= 50 ? 'bg-warn/15 text-warn' : 'bg-bad/15 text-bad';
  return (
    <span class={`rounded-full px-2 text-[13px] ${tone}`}>
      {STATUS_AR[p.status] ?? p.status}
      {chance !== null && chance < 100 ? ` ${chance}%` : ''}
    </span>
  );
}

function PlayerRow(p: { sp: SquadPlayer; pl: PlayerSlim | undefined; team: string }) {
  const { sp, pl } = p;
  return (
    <li class="flex items-start gap-3 py-2.5">
      <div class="grid h-9 w-11 shrink-0 place-items-center rounded-lg bg-card2 text-[13px] font-semibold text-mute">{p.team}</div>
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-semibold">
            <Name>{sp.name}</Name>
          </span>
          {sp.isCaptain && <span class="rounded bg-brand px-1.5 text-[13px] font-bold text-bg">C</span>}
          {sp.isVice && <span class="rounded bg-card2 px-1.5 text-[13px] font-bold">V</span>}
          {statusChip(pl)}
        </div>
        <div class="text-xs text-mute">
          {POS_AR[sp.elementType]} · السعر {money(sp.now)} · البيع <span class={sp.sell < sp.now ? 'text-warn' : ''}>{money(sp.sell)}</span>
          {sp.purchase !== sp.now && <> · اشتريته {money(sp.purchase)}</>}
        </div>
        {pl?.news && <div class="mt-0.5 text-xs text-warn/90">{translateNews(pl.news) ?? <bdi>{pl.news}</bdi>}</div>}
      </div>
      <div class="text-end">
        <div class="font-bold">{pl?.event_points ?? sp.eventPoints}</div>
        <div class="text-[12px] text-mute">آخر جولة</div>
      </div>
    </li>
  );
}

export function Home() {
  const [res, setRes] = useState<Cached<TeamView> | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    try {
      const r = await cachedGet<TeamView>('/api/team');
      setRes(r);
      setErr('');
      return r;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setToken(null);
        navigate('/onboarding', true);
      } else setErr('مش قادر أجيب البيانات دلوقتي');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    peekCache<TeamView>('/api/team').then((c) => c && setRes((r) => r ?? { ...c, offline: false }));
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const r = await load();
      // فريق جديد: السيرفر بيجهز البيانات في ثواني
      if (r?.data.pending && tries++ < 15) timer = setTimeout(poll, 4000);
    };
    poll();
    return () => clearTimeout(timer);
  }, []);

  const v = res?.data;
  if (!v || v.pending) {
    return (
      <main class="pt-safe space-y-3 px-4">
        <h1 class="mt-2 text-lg font-bold">FPL Pro</h1>
        {v?.next && <Countdown gw={v.next.id} at={v.next.deadline_time} />}
        {err ? <ErrorBox>{err}</ErrorBox> : <p class="text-sm text-mute">بنجهّز بيانات فريقك… ثواني.</p>}
        <Skeleton h="h-28" />
        <Skeleton h="h-40" />
        <Skeleton h="h-72" />
      </main>
    );
  }

  const t = v.team;
  const rankDelta = t.lastOverallRank && t.overallRank ? t.lastOverallRank - t.overallRank : null;
  const starters = t.squad.filter((p) => p.position <= 11);
  const bench = t.squad.filter((p) => p.position > 11);
  const ft = t.freeTransfers;
  const leagues = t.leagues.filter((l) => !v.followed || v.followed.includes(l.id));

  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2 flex items-center justify-between">
        <div>
          <h1 class="text-lg font-bold">{t.name}</h1>
          <p class="text-xs text-mute">
            <bdi>{t.manager}</bdi> · الجولة {t.event}
          </p>
        </div>
        <button onClick={load} disabled={busy} class="min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 text-sm text-mute" aria-label="تحديث">
          <span class={busy ? 'inline-block animate-spin' : ''}>↻</span>
        </button>
      </header>

      {v.next && <Countdown gw={v.next.id} at={v.next.deadline_time} />}

      {v.review && <ReviewCard r={v.review} />}
      <PlanCard />
      <RatingCard team={t} />
      <LedgerCard />

      <Card title="تنبيهات فريقي" id="alerts">
        {v.issues.length ? (
          <ul class="space-y-2">
            {v.issues.map((i, n) => (
              <li key={n} class={`flex gap-2 rounded-xl border p-2.5 text-sm ${LEVEL[i.level]}`}>
                <span>{ICON[i.kind]}</span>
                <span class="flex-1">
                  <bdi>{i.text}</bdi>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p class="text-sm text-mute">كله تمام، مفيش تنبيهات ✅</p>
        )}
      </Card>

      <Card title="فريقي بالأرقام">
        <div class="grid grid-cols-2 gap-2">
          <Stat label={`نقط الجولة ${t.event}`} value={fmt(t.eventPoints)} sub={v.current ? `المتوسط ${v.current.average_entry_score}` : undefined} tone={v.current && t.eventPoints >= v.current.average_entry_score ? 'up' : 'down'} />
          <Stat label="المجموع" value={fmt(t.totalPoints)} />
          <Stat label="الترتيب العام" value={fmt(t.overallRank)} sub={rankDelta ? `${rankDelta > 0 ? '⬆' : '⬇'} ${fmt(Math.abs(rankDelta))}` : undefined} tone={rankDelta ? (rankDelta > 0 ? 'up' : 'down') : undefined} />
          <Stat label={`تبديلات مجانية (ج${ft.forEvent})`} value={String(ft.effective)} sub={ft.override !== null ? `يدوي (المحسوب ${ft.computed})` : 'محسوبة من سجلّك'} />
          <Stat label="قيمة الفريق" value={money(t.value)} />
          <Stat label="البنك" value={money(t.bank)} />
          <Stat label="فلوس البيع الحقيقية" value={money(t.sellValue)} sub="لو بعت الكل + البنك" />
          <Stat label="الشيبس الباقية" value={t.chipsLeft.length ? t.chipsLeft.map((c) => CHIP_AR[c.name] ?? c.name).join('، ') : 'مفيش'} sub={t.chipsLeft[0] ? `لحد الجولة ${t.chipsLeft[0].stopEvent}` : undefined} />
          <Stat label="الشيبس اللي لعبتها" value={t.chipsUsed.length ? t.chipsUsed.map((c) => `${CHIP_AR[c.name] ?? c.name} (ج${c.event})`).join('، ') : 'لسه ولا واحدة'} />
        </div>
      </Card>

      {leagues.length > 0 && (
        <Card title="دورياتي">
          <ul class="divide-y divide-line">
            {leagues.map((l) => (
              <li key={l.id} class="flex items-center justify-between py-2 text-sm">
                <span class="truncate">
                  <bdi>{l.name}</bdi>
                </span>
                <span class="shrink-0 font-semibold">
                  {fmt(l.rank)}
                  <span class="text-mute">/{fmt(l.size)}</span>
                  {l.lastRank && l.rank && l.lastRank !== l.rank && <span class={`ms-1 text-xs ${l.rank < l.lastRank ? 'text-brand' : 'text-bad'}`}>{l.rank < l.lastRank ? '⬆' : '⬇'}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="الفريق" id="team" action={<span class="text-xs text-mute">تشكيلة الجولة {t.event}</span>}>
        <ul class="divide-y divide-line">
          {starters.map((sp) => (
            <PlayerRow key={sp.id} sp={sp} pl={v.players[sp.id]} team={v.teams[sp.team] ?? ''} />
          ))}
        </ul>
        <h3 class="mt-3 border-t border-line pt-3 text-sm text-mute">البنش</h3>
        <ul class="divide-y divide-line opacity-90">
          {bench.map((sp) => (
            <PlayerRow key={sp.id} sp={sp} pl={v.players[sp.id]} team={v.teams[sp.team] ?? ''} />
          ))}
        </ul>
      </Card>

      {v.watchlist.length > 0 && (
        <Card title="قايمة المتابعة">
          <ul class="divide-y divide-line">
            {v.watchlist.map((p) => (
              <li key={p.id} class="flex items-center justify-between py-2 text-sm">
                <span>
                  <Name>{p.web_name}</Name> <span class="text-xs text-mute">{v.teams[p.team]}</span>
                </span>
                <span class="flex items-center gap-2">
                  {statusChip(p)} <span class="font-semibold">{money(p.now_cost)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Updated at={res.at} offline={res.offline} />
    </main>
  );
}
