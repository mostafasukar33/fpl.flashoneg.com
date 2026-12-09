/**
 * الجدولة الداخلية للمحرك (PLAN قسم 5 + سياسة الـ CPU في DECISIONS D12).
 * الـ cron بيصحّي المحرك كل دقيقة، والدالة دي بتقرر فيه شغل ولا لأ، وشغلانة واحدة بس في كل تشغيلة:
 * - تحميل bootstrap واحد بالكتير في التشغيلة، ومن غير شغل تقيل تاني معاه.
 * - الإرسال (outbox) في تشغيلة لوحده، بعد التشغيلة اللي ولّدت التنبيهات.
 * - fixtures / event-status / الفرق: ملفات صغيرة، كل واحد في تشغيلة.
 */

export type JobName = 'deliver' | 'deadline' | 'report' | 'bootstrap' | 'teams' | 'eventStatus' | 'fixtures' | 'allPlayers' | 'history' | 'model' | 'plan' | 'rivals' | 'live' | 'matchday' | 'odds';

export interface Job {
  name: JobName;
  reason: string;
  /** للـ deadline: النوع والجولة، وللـ teams والـ plan: الفريق، وللـ history: الجولة */
  arg?: { kind?: 'deadline24' | 'deadline2'; gw?: number; teamId?: number };
}

export interface EngineState {
  lastRun: Partial<Record<JobName, number>>;
  /** الديدلاينز الجاية من bootstrap */
  deadlines: { gw: number; at: number }[];
  /** مواعيد تغيير الأسعار (00:00 UTC كل يوم) */
  priceDeadlines: number[];
  /** شبابيك الماتشات من fixtures: من الكيك أوف لحد +2.5 ساعة */
  matchWindows: { start: number; end: number }[];
  /** تذكيرات الديدلاين اللي اتعملت: "deadline24:15" */
  done: Record<string, number>;
  /** تقرير الجولة شغال على مراحل: bootstrap جديد ← الفرق ← الإرسال */
  report: { gw: number; stage: 'boot' | 'teams' | 'send'; teamsDone: number[] } | null;
  /** الفرق المسجلة وآخر تحديث ليها */
  teams: { id: number; updatedAt: number; attemptAt?: number }[];
  /** فرق لازم تتحدث دلوقتي (تسجيل جديد أو تغيير إعدادات) */
  staleTeams: number[];
  /** bootstrap لازم يتحمّل في أول فرصة (watchlist اتغيرت مثلًا) */
  forceBootstrap: boolean;
  /** آخر جولة اتعملها تقرير أو اتعدّت */
  reportedGw: number;
  /** الجولة الحالية (is_current) */
  currentGw: number | null;
  /** الموديل والمساعد (المرحلة 2) */
  brain: BrainState;
  /** اللايف والدوري (المرحلة 3) */
  live: LiveState;
}

export interface LiveState {
  /** الجولة اللي ديدلاينها عدّى وبنتابعها (0 = لسه) */
  gw: number;
  /** المنافسين اتحملوا كلهم للجولة دي وإشعار 12 اتعمل */
  rivalsDone: boolean;
  /** آخر سحب للماتشات اللايف */
  pollAt: number;
  /** أيام الماتشات (بتوقيت القاهرة) اللي اتعملها إشعار 10 أو اتعدّت */
  daysDone: string[];
  /** يوم خلص ومستني حساب النقط (تشغيلة لوحدها لأنها بتقرا live كامل) */
  dayPending: string | null;
}

export const EMPTY_LIVE: LiveState = { gw: 0, rivalsDone: false, pollAt: 0, daysDone: [], dayPending: null };

export interface BrainState {
  /** آخر جولة اتضافت للمواصفات، وإمتى */
  featuresGw: number;
  featuresAt: number;
  /** آخر جولة خلصت واتراجعت (finished + data_checked) */
  lastFinishedGw: number;
  /** آخر تحميل لكل اللعيبة (bootstrap كامل) */
  allPlayersAt: number;
  /** آخر تحميل لماتشات الأفق */
  fixturesAt: number;
  /** آخر مرة الموديل اتحسب */
  modelAt: number;
  /** آخر خطة لكل فريق */
  plansAt: Record<string, number>;
  /** آخر مرة أسعار مراهنات جديدة وصلت (D34: الموديل يتعاد لما تيجي) */
  marketAt?: number;
  /** نسخة الموديل اللي اتحسب بيها آخر مرة (D34: النشر بنسخة جديدة بيعيد الموديل) */
  modelVer?: string;
}

export const EMPTY_BRAIN: BrainState = { featuresGw: 0, featuresAt: 0, lastFinishedGw: 0, allPlayersAt: 0, fixturesAt: 0, modelAt: 0, plansAt: {} };

export const EMPTY_STATE: EngineState = {
  lastRun: {},
  deadlines: [],
  priceDeadlines: [],
  matchWindows: [],
  done: {},
  report: null,
  teams: [],
  staleTeams: [],
  forceBootstrap: true,
  reportedGw: 0,
  currentGw: null,
  brain: EMPTY_BRAIN,
  live: EMPTY_LIVE,
};

const MIN = 60_000;
const HOUR = 60 * MIN;

export const INTERVALS = {
  bootstrapNormal: 30 * MIN,
  bootstrapHot: 5 * MIN, // آخر 6 ساعات قبل الديدلاين
  hotWindowBeforeDeadline: 6 * HOUR,
  priceChecks: [4 * HOUR, 1 * HOUR], // قبل تغيير الأسعار
  eventStatusNormal: 15 * MIN,
  eventStatusMatches: 5 * MIN,
  teams: 6 * HOUR,
  teamsAfterDeadline: 45 * MIN, // FPL بيبقى "بيتحدّث" شوية بعد الديدلاين
  fixtures: 12 * HOUR,
  teamRetry: 10 * MIN,
  teamRetryStale: 2 * MIN,
  /** التذكير محتاج bootstrap أحدث من كده */
  freshForDeadline: 35 * MIN,
  /** كل اللعيبة (للموديل): كل 6 ساعات، وقبل التذكيرات بشوية عشان الخطة تبقى طازة */
  allPlayers: 6 * HOUR,
  allPlayersBeforeReminders: [25 * HOUR, 3 * HOUR],
  /** الموديل مايتحسبش أكتر من مرة كل كده (إلا لو جولة جديدة اتضافت) */
  modelMinGap: 20 * MIN,
  /** سحب الماتشات اللايف (fixtures?event = ملف صغير) وقت الماتشات */
  livePoll: 2 * MIN,
  /** أسعار المراهنات (football-data.co.uk، D31): مرتين في اليوم، وكل 3 ساعات في آخر 30 ساعة قبل الديدلاين */
  odds: 12 * HOUR,
  oddsNearDeadline: 3 * HOUR,
  oddsWindow: 30 * HOUR,
} as const;

function oddsInterval(s: EngineState, now: number): number {
  const d = upcomingDeadline(s, now);
  return d && d.at - now <= INTERVALS.oddsWindow ? INTERVALS.oddsNearDeadline : INTERVALS.odds;
}

const since = (s: EngineState, j: JobName, now: number) => now - (s.lastRun[j] ?? 0);

export function upcomingDeadline(s: EngineState, now: number) {
  return s.deadlines.filter((d) => d.at > now).sort((a, b) => a.at - b.at)[0];
}

export function inMatchWindow(s: EngineState, now: number): boolean {
  return s.matchWindows.some((w) => now >= w.start && now <= w.end);
}

/** تذكير ديدلاين مستحق؟ (24 ساعة لو لسه قبل الساعتين، وساعتين لحد الديدلاين) */
export function dueDeadline(s: EngineState, now: number): Job | null {
  for (const d of s.deadlines) {
    if (now >= d.at) continue;
    const m2 = d.at - 2 * HOUR;
    const m24 = d.at - 24 * HOUR;
    if (now >= m2 && !s.done[`deadline2:${d.gw}`]) return { name: 'deadline', reason: `2h before GW${d.gw}`, arg: { kind: 'deadline2', gw: d.gw } };
    if (now >= m24 && now < m2 && !s.done[`deadline24:${d.gw}`]) return { name: 'deadline', reason: `24h before GW${d.gw}`, arg: { kind: 'deadline24', gw: d.gw } };
  }
  return null;
}

function bootstrapDue(s: EngineState, now: number): string | null {
  if (s.forceBootstrap) return 'forced';
  const last = s.lastRun.bootstrap ?? 0;
  const d = upcomingDeadline(s, now);
  const hot = d && d.at - now <= INTERVALS.hotWindowBeforeDeadline;
  if (since(s, 'bootstrap', now) >= (hot ? INTERVALS.bootstrapHot : INTERVALS.bootstrapNormal)) return hot ? 'hot (deadline < 6h)' : 'interval';
  // قبل تغيير الأسعار بـ 4 ساعات وبساعة: تحميل جديد لو آخر واحد قبل العلامة
  for (const pd of s.priceDeadlines) {
    for (const before of INTERVALS.priceChecks) {
      const mark = pd - before;
      if (now >= mark && now < pd && last < mark) return `price check ${before / HOUR}h`;
    }
  }
  // بعد الديدلاين: الجولة الجديدة بقت current
  const passed = s.deadlines.filter((x) => x.at <= now && x.at > last).length;
  if (passed) return 'deadline passed';
  return null;
}

function teamDue(s: EngineState, now: number): Job | null {
  const tried = (id: number) => now - (s.teams.find((t) => t.id === id)?.attemptAt ?? 0);
  const stale = s.staleTeams.find((id) => tried(id) >= INTERVALS.teamRetryStale);
  if (stale !== undefined) return { name: 'teams', reason: 'stale', arg: { teamId: stale } };
  const lastDeadline = s.deadlines.filter((d) => d.at <= now).sort((a, b) => b.at - a.at)[0];
  for (const t of s.teams) {
    if (tried(t.id) < INTERVALS.teamRetry) continue; // محاولة فاشلة قريبة: نستنى شوية
    if (lastDeadline && now >= lastDeadline.at + INTERVALS.teamsAfterDeadline && t.updatedAt < lastDeadline.at + INTERVALS.teamsAfterDeadline)
      return { name: 'teams', reason: `after GW${lastDeadline.gw} deadline`, arg: { teamId: t.id } };
    if (now - t.updatedAt >= INTERVALS.teams) return { name: 'teams', reason: 'interval', arg: { teamId: t.id } };
  }
  return null;
}

/** شغل الموديل والمساعد: كل اللعيبة ← التاريخ ← الموديل ← الخطط (كل واحد في تشغيلة لوحده) */
export function brainDue(s: EngineState, now: number, modelVer?: string): Job | null {
  const b = s.brain ?? EMPTY_BRAIN;
  const d = upcomingDeadline(s, now);
  let playersReason: string | null = null;
  if (!b.allPlayersAt) playersReason = 'first';
  else if (now - b.allPlayersAt >= INTERVALS.allPlayers) playersReason = 'interval';
  else if (d) {
    for (const before of INTERVALS.allPlayersBeforeReminders) {
      const mark = d.at - before;
      if (now >= mark && now < d.at && b.allPlayersAt < mark) playersReason = `before reminder (${before / HOUR}h)`;
    }
  }
  if (playersReason) return { name: 'allPlayers', reason: playersReason };
  if (b.featuresGw < b.lastFinishedGw) return { name: 'history', reason: `GW${b.featuresGw + 1}`, arg: { gw: b.featuresGw + 1 } };
  if (!b.fixturesAt) return null; // لسه ماتشات الأفق متحملتش (شغلانة fixtures)
  const inputsAt = Math.max(b.allPlayersAt, b.fixturesAt, b.featuresAt, b.marketAt ?? 0);
  if (b.modelAt < inputsAt && (b.modelAt === 0 || now - b.modelAt >= INTERVALS.modelMinGap))
    return { name: 'model', reason: b.modelAt ? 'new inputs' : 'first' };
  // نسخة جديدة اتنشرت (موديل أو مواصفات اتغيرت): نعيد الموديل من غير ما نستنى بيانات جديدة
  if (modelVer && b.modelAt && b.modelVer !== modelVer) return { name: 'model', reason: 'new version' };
  if (b.modelAt) {
    for (const t of s.teams) {
      const at = b.plansAt[String(t.id)] ?? 0;
      if (at < b.modelAt || at < t.updatedAt) return { name: 'plan', reason: at ? 'updated' : 'first', arg: { teamId: t.id } };
    }
  }
  return null;
}

/** آخر ديدلاين عدّى */
export function lastDeadline(s: EngineState, now: number) {
  return s.deadlines.filter((d) => d.at <= now).sort((a, b) => b.at - a.at)[0];
}

/** اللايف: سحب الماتشات وقت اللعب، وحساب يوم خلص، والمنافسين بعد الديدلاين */
export function liveDue(s: EngineState, now: number): Job | null {
  const l = s.live ?? EMPTY_LIVE;
  if (l.dayPending) return { name: 'matchday', reason: l.dayPending };
  if (s.currentGw !== null && inMatchWindow(s, now) && now - l.pollAt >= INTERVALS.livePoll) return { name: 'live', reason: `GW${s.currentGw}` };
  return null;
}

export function rivalsDue(s: EngineState, now: number): Job | null {
  const l = s.live ?? EMPTY_LIVE;
  const d = lastDeadline(s, now);
  if (!d || now < d.at + INTERVALS.teamsAfterDeadline) return null;
  if (l.gw !== d.gw || !l.rivalsDone) return { name: 'rivals', reason: `GW${d.gw}`, arg: { gw: d.gw } };
  return null;
}

/** الشغلانة الجاية، أو null لو مفيش حاجة (التشغيلة تطلع على طول) */
/** marketOn: أسعار المراهنات داخلة في الموديل (params.market)، فتشغيلة الأسعار شغالة */
/** modelVer: نسخة الكود المنشورة، ولو اتغيرت الموديل بيتعاد (D34) */
export function pickJob(s: EngineState, now: number, outboxDue: boolean, marketOn = false, modelVer?: string): Job | null {
  if (outboxDue) return { name: 'deliver', reason: 'outbox' };

  if (s.report) {
    if (s.report.stage === 'boot') return { name: 'bootstrap', reason: `report GW${s.report.gw}` };
    if (s.report.stage === 'teams') {
      const t = s.teams.find((x) => !s.report!.teamsDone.includes(x.id));
      if (t) return { name: 'teams', reason: `report GW${s.report.gw}`, arg: { teamId: t.id } };
    }
    return { name: 'report', reason: `GW${s.report.gw}`, arg: { gw: s.report.gw } };
  }

  const dl = dueDeadline(s, now);
  if (dl) {
    // التذكير لازم يبقى على بيانات طازة
    if (since(s, 'bootstrap', now) > INTERVALS.freshForDeadline) return { name: 'bootstrap', reason: `fresh data for ${dl.reason}` };
    return dl;
  }

  if (s.staleTeams.length) {
    const t = teamDue(s, now);
    if (t) return t;
  }
  const b = bootstrapDue(s, now);
  if (b) return { name: 'bootstrap', reason: b };

  if (s.currentGw !== null && since(s, 'eventStatus', now) >= (inMatchWindow(s, now) ? INTERVALS.eventStatusMatches : INTERVALS.eventStatusNormal))
    return { name: 'eventStatus', reason: inMatchWindow(s, now) ? 'match window' : 'interval' };

  const lv = liveDue(s, now);
  if (lv) return lv;

  const t = teamDue(s, now);
  if (t) return t;

  const rv = rivalsDue(s, now);
  if (rv) return rv;

  if (since(s, 'fixtures', now) >= INTERVALS.fixtures || !(s.brain ?? EMPTY_BRAIN).fixturesAt) return { name: 'fixtures', reason: 'interval' };
  if (marketOn && since(s, 'odds', now) >= oddsInterval(s, now)) return { name: 'odds', reason: 'interval' };
  return brainDue(s, now, modelVer);
}

/** أقرب وقت ممكن يبقى فيه شغل (عشان التشغيلات اللي قبله تطلع من غير ما تقرا حاجة) */
export function nextWake(s: EngineState, now: number, outboxNext: number | null, marketOn = false, modelVer?: string): number {
  const c: number[] = [];
  if (outboxNext !== null) c.push(outboxNext);
  const d = upcomingDeadline(s, now);
  const hot = d && d.at - now <= INTERVALS.hotWindowBeforeDeadline;
  c.push((s.lastRun.bootstrap ?? 0) + (hot ? INTERVALS.bootstrapHot : INTERVALS.bootstrapNormal));
  if (d) c.push(d.at - 24 * HOUR, d.at - 2 * HOUR, d.at - INTERVALS.hotWindowBeforeDeadline, d.at, d.at + INTERVALS.teamsAfterDeadline);
  for (const pd of s.priceDeadlines) for (const b of INTERVALS.priceChecks) c.push(pd - b);
  if (s.currentGw !== null) c.push((s.lastRun.eventStatus ?? 0) + INTERVALS.eventStatusMatches);
  for (const t of s.teams) c.push(t.updatedAt + INTERVALS.teams);
  c.push((s.lastRun.fixtures ?? 0) + INTERVALS.fixtures);
  if (marketOn) c.push((s.lastRun.odds ?? 0) + oddsInterval(s, now));
  const b = s.brain ?? EMPTY_BRAIN;
  c.push(b.allPlayersAt + INTERVALS.allPlayers, b.modelAt + INTERVALS.modelMinGap);
  if (d) for (const before of INTERVALS.allPlayersBeforeReminders) c.push(d.at - before);
  // شغل العقل المستني (زي history جولة ورا جولة): نصحى بعد دقيقة، شغلانة واحدة في كل مرة (D12)
  if (brainDue(s, now, modelVer) || rivalsDue(s, now) || s.live?.dayPending) c.push(now + MIN);
  const ld = lastDeadline(s, now);
  if (ld) c.push(ld.at + INTERVALS.teamsAfterDeadline);
  if (d) c.push(d.at + INTERVALS.teamsAfterDeadline);
  for (const w of s.matchWindows) c.push(w.start, Math.max(w.start, (s.live?.pollAt ?? 0) + INTERVALS.livePoll));
  const future = c.filter((x) => x > now);
  return future.length ? Math.min(...future) : now + 15 * MIN;
}
