import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildTeamSummary, defaultLeagues } from '../src/fpl/team';
import { summarizeBootstrapHead, type PlayerSlim } from '../src/fpl/types';

// بيانات حقيقية لفريق صاحب المشروع بعد الجولة 14 (9/12/2026)
const fx = JSON.parse(readFileSync(new URL('./fixtures/team/team-3502303-gw14.json', import.meta.url), 'utf8'));
const boot = summarizeBootstrapHead(fx.head);
const players = new Map<number, PlayerSlim>(fx.players.map((p: PlayerSlim) => [p.id, p]));
const input = { entry: fx.entry, history: fx.history, transfers: fx.transfers, picks: fx.picks, players, boot };

describe('team summary (real team 3502303 after GW14)', () => {
  const s = buildTeamSummary(input);
  it('free transfers for GW15 = 4 (confirmed in the official app)', () => {
    expect(s.freeTransfers).toEqual({ computed: 4, override: null, effective: 4, forEvent: 15 });
  });
  it('bank, value and points come from the last picks', () => {
    expect(s.bank).toBe(26);
    expect(s.value).toBe(1028);
    expect(s.totalPoints).toBe(827);
    expect(s.squad).toHaveLength(15);
  });
  it('selling prices follow the 50% sell-on rule per player', () => {
    for (const p of s.squad) {
      if (p.now <= p.purchase) expect(p.sell).toBe(p.now);
      else expect(p.sell).toBe(p.purchase + Math.floor((p.now - p.purchase) / 2));
    }
    expect(s.sellValue).toBe(s.squad.reduce((a, p) => a + p.sell, 0) + 26);
    expect(s.sellValue).toBeLessThanOrEqual(s.value);
  });
  it('chips left in the first half = free hit and triple captain', () => {
    expect(s.chipsLeft.map((c) => c.name).sort()).toEqual(['3xc', 'freehit']);
    expect(s.chipsLeft.every((c) => c.stopEvent === 19)).toBe(true);
  });
  it('override applies only to the next gameweek', () => {
    expect(buildTeamSummary({ ...input, ftOverride: { event: 15, value: 5 } }).freeTransfers.effective).toBe(5);
    expect(buildTeamSummary({ ...input, ftOverride: { event: 14, value: 5 } }).freeTransfers.effective).toBe(4);
  });
  it('default leagues = the 3 small private leagues', () => {
    expect(defaultLeagues(fx.entry).sort((a, b) => a - b)).toEqual([268773, 365696, 1311786]);
  });
});
