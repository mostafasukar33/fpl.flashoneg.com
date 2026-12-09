import { describe, expect, it } from 'vitest';
import { EMPTY_BRAIN, EMPTY_LIVE, EMPTY_STATE, INTERVALS, nextWake, pickJob, type EngineState } from '../src/engine/schedule';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DL15 = Date.parse('2026-12-12T13:30:00Z');
const FAR = Date.parse('2100-01-01T00:00:00Z');
const base = (o: Partial<EngineState> = {}): EngineState => ({
  ...structuredClone(EMPTY_STATE),
  forceBootstrap: false,
  deadlines: [{ gw: 15, at: DL15 }, { gw: 16, at: Date.parse('2026-12-19T11:00:00Z') }],
  priceDeadlines: [Date.parse('2026-12-10T00:00:00Z'), Date.parse('2026-12-11T00:00:00Z'), Date.parse('2026-12-12T00:00:00Z')],
  currentGw: 14,
  // الموديل والخطط "طازة" في اختبارات المرحلة 1 (ليها اختبارات لوحدها تحت)
  brain: { ...EMPTY_BRAIN, allPlayersAt: FAR, fixturesAt: FAR, modelAt: FAR, plansAt: { '1': FAR, '7': FAR } },
  // المنافسين اتحملوا (ليهم اختبارات لوحدهم تحت)
  live: { ...EMPTY_LIVE, gw: 15, rivalsDone: true },
  ...o,
});

describe('engine schedule (PLAN §5 + D12)', () => {
  it('does nothing when everything is fresh (tick exits immediately)', () => {
    const now = Date.parse('2026-12-09T10:00:00Z');
    const s = base({ lastRun: { bootstrap: now - 5 * MIN, eventStatus: now - 5 * MIN, fixtures: now - HOUR }, teams: [{ id: 1, updatedAt: now - HOUR }] });
    expect(pickJob(s, now, false)).toBeNull();
    expect(nextWake(s, now, null)).toBeGreaterThan(now);
  });

  it('outbox delivery always comes first and alone', () => {
    expect(pickJob(base({ forceBootstrap: true }), Date.now(), true)?.name).toBe('deliver');
  });

  it('bootstrap every 30 min normally, every 5 min in the last 6h before the deadline', () => {
    const normal = Date.parse('2026-12-11T10:00:00Z');
    expect(pickJob(base({ lastRun: { bootstrap: normal - 20 * MIN, eventStatus: normal, fixtures: normal } }), normal, false)).toBeNull();
    expect(pickJob(base({ lastRun: { bootstrap: normal - 31 * MIN, eventStatus: normal, fixtures: normal } }), normal, false)?.name).toBe('bootstrap');
    const hot = DL15 - 3 * HOUR;
    const j = pickJob(base({ done: { 'deadline24:15': 1 }, lastRun: { bootstrap: hot - 6 * MIN, eventStatus: hot, fixtures: hot } }), hot, false);
    expect(j?.name).toBe('bootstrap');
    expect(j?.reason).toContain('hot');
  });

  it('refreshes bootstrap 4h and 1h before the price change', () => {
    const pd = Date.parse('2026-12-11T00:00:00Z');
    const at4 = pd - 4 * HOUR + MIN;
    const j = pickJob(base({ lastRun: { bootstrap: at4 - 10 * MIN, eventStatus: at4, fixtures: at4 } }), at4, false);
    expect(j?.reason).toBe('price check 4h');
    const at1 = pd - HOUR + MIN;
    expect(pickJob(base({ lastRun: { bootstrap: at1 - 10 * MIN, eventStatus: at1, fixtures: at1 } }), at1, false)?.reason).toBe('price check 1h');
  });

  it('24h reminder fires on time (Friday 13:30 UTC for GW15) after fresh data', () => {
    const at = DL15 - 24 * HOUR;
    const stale = base({ lastRun: { bootstrap: at - 40 * MIN, eventStatus: at, fixtures: at } });
    expect(pickJob(stale, at, false)?.reason).toContain('fresh data');
    const fresh = base({ lastRun: { bootstrap: at - 10 * MIN, eventStatus: at, fixtures: at } });
    expect(pickJob(fresh, at, false)).toMatchObject({ name: 'deadline', arg: { kind: 'deadline24', gw: 15 } });
    expect(pickJob(fresh, at - MIN, false)?.name).not.toBe('deadline');
    expect(nextWake(base({ lastRun: { bootstrap: at - 2 * MIN, eventStatus: at - 2 * MIN, fixtures: at } }), at - 2 * MIN, null)).toBeLessThanOrEqual(at);
  });

  it('2h reminder after the 24h one, and the 24h one is skipped if too late', () => {
    const at = DL15 - 2 * HOUR + MIN;
    const s = base({ lastRun: { bootstrap: at - MIN, eventStatus: at, fixtures: at } });
    expect(pickJob(s, at, false)).toMatchObject({ name: 'deadline', arg: { kind: 'deadline2', gw: 15 } });
    s.done['deadline2:15'] = at;
    expect(pickJob(s, at, false)?.name).not.toBe('deadline'); // الـ 24 ساعة اتأخر: مش هيتبعت
    expect(pickJob(s, DL15 + MIN, false)?.name).not.toBe('deadline');
  });

  it('report runs in stages: fresh bootstrap → every team → send', () => {
    const now = Date.now();
    const s = base({ report: { gw: 14, stage: 'boot', teamsDone: [] }, teams: [{ id: 1, updatedAt: now }, { id: 2, updatedAt: now }] });
    expect(pickJob(s, now, false)?.name).toBe('bootstrap');
    s.report!.stage = 'teams';
    expect(pickJob(s, now, false)).toMatchObject({ name: 'teams', arg: { teamId: 1 } });
    s.report!.teamsDone.push(1, 2);
    expect(pickJob(s, now, false)).toMatchObject({ name: 'report', arg: { gw: 14 } });
  });

  it('event-status every 15 min, every 5 min during matches', () => {
    const now = Date.parse('2026-12-13T15:00:00Z');
    const s = base({ deadlines: [], lastRun: { bootstrap: now, eventStatus: now - 6 * MIN, fixtures: now } });
    expect(pickJob(s, now, false)).toBeNull();
    s.matchWindows = [{ start: now - HOUR, end: now + HOUR }];
    expect(pickJob(s, now, false)?.name).toBe('eventStatus');
  });

  it('teams: new registrations first, then every 6h and after the deadline, with retry back-off', () => {
    const now = DL15 + INTERVALS.teamsAfterDeadline + MIN;
    const s = base({ lastRun: { bootstrap: now, eventStatus: now, fixtures: now }, teams: [{ id: 7, updatedAt: DL15 - HOUR }] });
    expect(pickJob(s, now, false)).toMatchObject({ name: 'teams', reason: 'after GW15 deadline' });
    s.teams[0]!.attemptAt = now - 2 * MIN;
    expect(pickJob(s, now, false)).toBeNull();
    s.staleTeams = [7];
    s.teams[0]!.attemptAt = now - 3 * MIN;
    expect(pickJob(s, now, false)).toMatchObject({ name: 'teams', reason: 'stale' });
  });
});

describe('brain jobs (phase 2): players → history → model → plans', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const base = (): EngineState => ({
    ...structuredClone(EMPTY_STATE),
    forceBootstrap: false,
    lastRun: { bootstrap: now - 60_000, eventStatus: now - 60_000, fixtures: now - 60_000 },
    deadlines: [{ gw: 15, at: Date.parse('2026-12-12T13:30:00Z') }],
    teams: [{ id: 3502303, updatedAt: now - 60_000 }],
    currentGw: 14,
    brain: { ...EMPTY_BRAIN, plansAt: {} },
  });
  it('first: all players, then history one gameweek at a time', () => {
    const s = base();
    expect(pickJob(s, now, false)?.name).toBe('fixtures'); // ماتشات الأفق لسه متحملتش
    s.brain.fixturesAt = now - 60_000;
    expect(pickJob(s, now, false)).toMatchObject({ name: 'allPlayers', reason: 'first' });
    s.brain.allPlayersAt = now - 60_000;
    s.brain.lastFinishedGw = 14;
    expect(pickJob(s, now, false)).toMatchObject({ name: 'history', arg: { gw: 1 } });
    s.brain.featuresGw = 13;
    expect(pickJob(s, now, false)).toMatchObject({ name: 'history', arg: { gw: 14 } });
    // شغل مستني ← الـ alarm بعد دقيقة، مش بعد ربع ساعة
    expect(nextWake(s, now, null)).toBe(now + 60_000);
  });
  it('then the model, then a plan for each team; nothing more until inputs change', () => {
    const s = base();
    Object.assign(s.brain, { fixturesAt: now - 120_000, allPlayersAt: now - 120_000, lastFinishedGw: 14, featuresGw: 14, featuresAt: now - 60_000 });
    expect(pickJob(s, now, false)).toMatchObject({ name: 'model', reason: 'first' });
    s.brain.modelAt = now - 30_000;
    expect(pickJob(s, now, false)).toMatchObject({ name: 'plan', arg: { teamId: 3502303 } });
    s.brain.plansAt['3502303'] = now - 10_000;
    expect(pickJob(s, now, false)).toBeNull();
    // الفريق اتحدث ← خطة جديدة
    s.teams[0]!.updatedAt = now - 5_000;
    expect(pickJob(s, now, false)?.name).toBe('plan');
  });
  it('the model waits 20 minutes between runs unless it never ran', () => {
    const s = base();
    Object.assign(s.brain, { fixturesAt: now - 60_000, allPlayersAt: now - 60_000, lastFinishedGw: 14, featuresGw: 14, featuresAt: now - 60_000, modelAt: now - 5 * 60_000, plansAt: { '3502303': now } });
    expect(pickJob(s, now, false)).toBeNull();
    s.lastRun.eventStatus = now + 16 * 60_000;
    expect(pickJob(s, now + 16 * 60_000, false)).toMatchObject({ name: 'model' });
  });
  it('D34: نسخة جديدة اتنشرت أو أسعار جديدة وصلت ← الموديل يتعاد من غير ما يستنى بيانات', () => {
    const s = base();
    Object.assign(s.brain, { fixturesAt: now - 3 * 3600_000, allPlayersAt: now - 3 * 3600_000, lastFinishedGw: 14, featuresGw: 14, featuresAt: now - 3 * 3600_000, modelAt: now - 2 * 3600_000, modelVer: 'old', plansAt: { '3502303': now } });
    expect(pickJob(s, now, false, false, 'old')).toBeNull();
    expect(pickJob(s, now, false, false, 'new')).toMatchObject({ name: 'model', reason: 'new version' });
    expect(nextWake(s, now, null, false, 'new')).toBe(now + 60_000);
    s.brain.modelVer = 'new';
    expect(pickJob(s, now, false, false, 'new')).toBeNull();
    s.brain.marketAt = now - 60_000;
    expect(pickJob(s, now, false, false, 'new')).toMatchObject({ name: 'model', reason: 'new inputs' });
  });
  it('refreshes all players 25h and 3h before the deadline so the reminder has a fresh plan', () => {
    const s = base();
    const dl = s.deadlines[0]!.at;
    Object.assign(s.brain, { fixturesAt: dl - 30 * 3600_000, allPlayersAt: dl - 26 * 3600_000, lastFinishedGw: 14, featuresGw: 14, modelAt: dl - 26 * 3600_000, plansAt: { '3502303': dl - 26 * 3600_000 } });
    s.lastRun = { bootstrap: dl - 25 * 3600_000 + 60_000, eventStatus: dl - 25 * 3600_000 + 60_000, fixtures: dl - 25 * 3600_000 };
    s.teams[0]!.updatedAt = dl - 26 * 3600_000;
    const t = dl - 25 * 3600_000 + 2 * 60_000;
    expect(pickJob(s, t, false)).toMatchObject({ name: 'allPlayers', reason: 'before reminder (25h)' });
    expect(nextWake({ ...s, brain: { ...s.brain, allPlayersAt: t } }, t, null)).toBeLessThanOrEqual(dl - 24 * 3600_000);
  });
});

describe('live and league (phase 3)', () => {
  const after = DL15 + INTERVALS.teamsAfterDeadline + MIN;
  const fresh = (now: number): EngineState =>
    base({ lastRun: { bootstrap: now, eventStatus: now, fixtures: now }, teams: [{ id: 7, updatedAt: now }], currentGw: 15, live: { ...EMPTY_LIVE } });
  it('rivals start 45 minutes after the deadline (after our own team refresh), then repeat until done', () => {
    const s = fresh(after);
    expect(pickJob(s, DL15 + 10 * MIN, false)).toBeNull();
    expect(pickJob(s, after, false)).toMatchObject({ name: 'rivals', arg: { gw: 15 } });
    s.live = { ...EMPTY_LIVE, gw: 15, rivalsDone: false };
    expect(pickJob(s, after, false)?.name).toBe('rivals');
    expect(nextWake(s, after, null)).toBe(after + MIN);
    s.live.rivalsDone = true;
    expect(pickJob(s, after, false)).toBeNull();
  });
  it('polls live fixtures every 2 minutes during a match window only', () => {
    const ko = DL15 + 90 * MIN;
    const s = fresh(ko);
    s.live = { ...EMPTY_LIVE, gw: 15, rivalsDone: true };
    s.matchWindows = [{ start: ko, end: ko + 150 * MIN }];
    s.lastRun.eventStatus = ko + 10 * MIN;
    expect(pickJob(s, ko + 10 * MIN, false)).toMatchObject({ name: 'live', reason: 'GW15' });
    s.live.pollAt = ko + 10 * MIN;
    expect(pickJob(s, ko + 11 * MIN, false)).toBeNull();
    expect(nextWake(s, ko + 11 * MIN, null)).toBe(ko + 12 * MIN);
    s.lastRun.eventStatus = ko + 12 * MIN;
    expect(pickJob(s, ko + 12 * MIN, false)?.name).toBe('live');
    expect(pickJob(s, ko + 200 * MIN, false)?.name).not.toBe('live');
  });
  it('a finished matchday is computed in its own run', () => {
    const s = fresh(after);
    s.live = { ...EMPTY_LIVE, gw: 15, rivalsDone: true, dayPending: '2026-12-12' };
    expect(pickJob(s, after, false)).toMatchObject({ name: 'matchday', reason: '2026-12-12' });
  });
});

describe('أسعار المراهنات (D31)', () => {
  const now = Date.parse('2026-12-09T10:00:00Z');
  const fresh = { bootstrap: now - 5 * MIN, eventStatus: now - 5 * MIN, fixtures: now - HOUR };
  it('مفيش تشغيلة أسعار لو السوق مش داخل في الموديل', () => {
    expect(pickJob(base({ lastRun: fresh, teams: [] }), now, false, false)).toBeNull();
  });
  it('مرتين في اليوم، وكل 3 ساعات في آخر 30 ساعة قبل الديدلاين', () => {
    expect(pickJob(base({ lastRun: fresh, teams: [] }), now, false, true)?.name).toBe('odds');
    expect(pickJob(base({ lastRun: { ...fresh, odds: now - 4 * HOUR }, teams: [] }), now, false, true)).toBeNull();
    const near = DL15 - 20 * HOUR;
    const f2 = { bootstrap: near - 5 * MIN, eventStatus: near - 5 * MIN, fixtures: near - HOUR, odds: near - 4 * HOUR };
    expect(pickJob(base({ lastRun: f2, teams: [], done: { 'deadline24:15': 1 } }), near, false, true)?.name).toBe('odds');
    expect(nextWake(base({ lastRun: { ...fresh, odds: now } }), now, null, true)).toBeLessThanOrEqual(now + INTERVALS.odds);
  });
});
