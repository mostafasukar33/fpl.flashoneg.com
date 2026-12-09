import { describe, expect, it } from 'vitest';
import { EMPTY_STATE, INTERVALS, nextWake, pickJob, type EngineState } from '../src/engine/schedule';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DL15 = Date.parse('2026-12-12T13:30:00Z');
const base = (o: Partial<EngineState> = {}): EngineState => ({
  ...structuredClone(EMPTY_STATE),
  forceBootstrap: false,
  deadlines: [{ gw: 15, at: DL15 }, { gw: 16, at: Date.parse('2026-12-19T11:00:00Z') }],
  priceDeadlines: [Date.parse('2026-12-10T00:00:00Z'), Date.parse('2026-12-11T00:00:00Z'), Date.parse('2026-12-12T00:00:00Z')],
  currentGw: 14,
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
