import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildLive, effectiveOwnership, provisionalBonus, teamLive, type LiveFixtureRaw, type PickIn } from '../src/live/live';
import { chipsLeft, finishedMatchdays, leagueInsight, leagueLive, matchEvents, reviewPlan, type Rival } from '../src/live/league';
import type { TeamSummary } from '../src/fpl/team';
import { buildLiveAlert, buildMatchdayAlert, buildRivalsAlert, reviewLine } from '../src/notify/alerts';
import type { PlanSummary } from '../src/plan/build';

const d = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/live-gw14.json.gz', import.meta.url))).toString('utf8')) as {
  elements: [number, number, number][];
  live14: any[];
  fixtures: LiveFixtureRaw[];
  picks: Record<string, { chip: string | null; subs: [number, number][]; points: number; bench: number; hits: number; transfers: number; picks: [number, number, number, number][] }>;
  leagues: Record<string, [number, string, string, number, number, number, number][]>;
};
const teamOf = new Map(d.elements.map(([id, t]) => [id, t]));
const typeMap = new Map(d.elements.map(([id, , ty]) => [id, ty]));
const typeOf = (id: number) => typeMap.get(id)!;
const toPicks = (p: [number, number, number, number][]): PickIn[] => p.map(([element, position, c, v]) => ({ element, position, is_captain: !!c, is_vice_captain: !!v }));
/**
 * الـ picks بعد الجولة بترجع بعد التبديلات الأوتوماتيك: اللي دخل مكانه في الـ XI (والـ XI متترتب بالمركز)،
 * واللي طلع خد مكان اللي دخل في البنش. فبنرجّع التشكيلة الأصلية من ده.
 */
function originalPicks(p: [number, number, number, number][], subs: [number, number][]): PickIn[] {
  const picks = toPicks(p);
  if (!subs.length) return picks;
  const by = new Map(picks.map((x) => [x.element, x]));
  const ins = new Set(subs.map((s) => s[1]));
  const outOfIn = new Map(subs.map(([o, i]) => [o, i]));
  const xi = picks.filter((x) => x.position <= 11 && !ins.has(x.element)).sort((a, b) => a.position - b.position);
  const starters = [...xi, ...subs.map(([o]) => by.get(o)!)];
  // جوه نفس المركز مكان اللي طلع الأصلي مش معروف: نحطه الأول (بترتيب التبديلات)، ده متسق مع أي لاعب مالعبش واتساب
  const isOut = (id: number) => (outOfIn.has(id) ? 0 : 1);
  const sorted = starters
    .map((x, k) => ({ x, k }))
    .sort((a, b) => typeOf(a.x.element) - typeOf(b.x.element) || isOut(a.x.element) - isOut(b.x.element) || a.k - b.k);
  const out: PickIn[] = sorted.map(({ x }, k) => ({ ...x, position: k + 1 }));
  for (const x of picks.filter((y) => y.position > 11)) {
    const inn = outOfIn.get(x.element);
    out.push({ ...(inn ? by.get(inn)! : x), position: x.position });
  }
  return out;
}

describe('provisional bonus from BPS (official tie rules)', () => {
  it('ties: 1st shared → 3,3,1; 2nd shared → 3,2,2; 3rd shared → 3,2,1,1', () => {
    const b = (vals: number[]) => [...provisionalBonus(vals.map((value, i) => ({ element: i + 1, value }))).values()];
    expect(b([40, 40, 30, 20])).toEqual([3, 3, 1]);
    expect(b([40, 30, 30, 20])).toEqual([3, 2, 2]);
    expect(b([40, 30, 20, 20, 10])).toEqual([3, 2, 1, 1]);
    expect(b([40, 40, 40, 20])).toEqual([3, 3, 3]);
  });
  it('matches the official bonus in every finished fixture GW1–14', () => {
    let n = 0;
    for (const f of d.fixtures.filter((x) => x.finished)) {
      const get = (id: string) => {
        const s = f.stats.find((x) => x.identifier === id)!;
        return [...s.h, ...s.a];
      };
      const official = new Map(get('bonus').map((x) => [x.element, x.value]));
      const ours = provisionalBonus(get('bps'));
      expect(Object.fromEntries(ours), `fixture ${f.id}`).toEqual(Object.fromEntries(official));
      n++;
    }
    expect(n).toBe(140);
  });
});

describe('team live points = official GW14 points for 115 league teams', () => {
  const ctx = buildLive(14, d.live14, d.fixtures, teamOf);
  it('the gameweek is final', () => {
    expect(ctx.final).toBe(true);
    expect([...ctx.players.values()].every((p) => p.provisional === 0)).toBe(true);
  });
  it('total, bench points and automatic subs all match', () => {
    const entries = Object.entries(d.picks);
    expect(entries.length).toBe(115);
    for (const [id, e] of entries) {
      const r = teamLive(originalPicks(e.picks, e.subs), e.chip, ctx, typeOf);
      expect(r.total, `entry ${id}`).toBe(e.points);
      expect(r.autoSubs.map((s) => [s.out, s.in]), `subs ${id}`).toEqual(e.subs);
      if (e.chip !== 'bboost') expect(r.bench, `bench ${id}`).toBe(e.bench);
    }
  });
  it('effective ownership: captains count double', () => {
    const teams = Object.values(d.picks).map((e) => ({ picks: originalPicks(e.picks, e.subs), chip: e.chip }));
    const eo = effectiveOwnership(teams, ctx, typeOf);
    const top = [...eo.entries()].sort((a, b) => b[1] - a[1])[0]!;
    expect(top[1]).toBeGreaterThan(1); // كابتن الأغلبية
  });
});

describe('live mid-gameweek', () => {
  // نرجّع الجولة 14 كأنها شغالة: ماتش واحد لسه مبدأش، وماتش شغال والبونص متضافش
  const fx = structuredClone(d.fixtures);
  const gw = fx.filter((f) => f.event === 14);
  const pending = gw[gw.length - 1]!;
  Object.assign(pending, { started: false, finished: false, finished_provisional: false, minutes: 0 });
  const running = gw[0]!;
  Object.assign(running, { finished: false, finished_provisional: false, minutes: 70 });
  const bonusStat = running.stats.find((s) => s.identifier === 'bonus')!;
  const officialBonus = new Map([...bonusStat.h, ...bonusStat.a].map((x) => [x.element, x.value]));
  bonusStat.h = [];
  bonusStat.a = [];
  const live = structuredClone(d.live14);
  const pendingTeams = new Set([pending.team_h, pending.team_a]);
  for (const e of live) {
    if (pendingTeams.has(teamOf.get(e.id)!)) Object.assign(e.stats, { minutes: 0, total_points: 0, bonus: 0, bps: 0 });
    if (officialBonus.has(e.id)) e.stats.total_points -= officialBonus.get(e.id)!;
  }
  const ctx = buildLive(14, live, fx, teamOf);

  it('adds provisional bonus for the running match (same as what became official)', () => {
    for (const [el, b] of officialBonus) {
      expect(ctx.players.get(el)!.provisional).toBe(b);
      expect(ctx.players.get(el)!.state).toBe('live');
    }
    expect(ctx.final).toBe(false);
  });
  it('players whose match has not started are not auto-subbed', () => {
    const someone = live.find((e) => pendingTeams.has(teamOf.get(e.id)!))!.id;
    expect(ctx.players.get(someone)!.state).toBe('pending');
    expect(ctx.players.get(someone)!.didNotPlay).toBe(false);
  });
  it('captain who did not play → vice gets the armband', () => {
    const dnp = [...ctx.players.values()].find((p) => p.didNotPlay && typeOf(p.id) !== 1)!;
    const played = [...ctx.players.values()].filter((p) => p.minutes > 0 && p.state === 'done' && typeOf(p.id) !== 1);
    const gk = [...ctx.players.values()].filter((p) => p.minutes > 0 && typeOf(p.id) === 1).slice(0, 2);
    const defs = played.filter((p) => typeOf(p.id) === 2).slice(0, 5);
    const mids = played.filter((p) => typeOf(p.id) === 3).slice(0, 5);
    const fwds = played.filter((p) => typeOf(p.id) === 4).slice(0, 3);
    // 4-4-2 والكابتن (وسط) مالعبش
    const ids = [gk[0]!.id, ...defs.slice(0, 4).map((p) => p.id), dnp.id, ...mids.slice(0, 3).map((p) => p.id), ...fwds.slice(0, 2).map((p) => p.id), gk[1]!.id, defs[4]!.id, mids[3]!.id, fwds[2]!.id];
    const picks: PickIn[] = ids.map((element, i) => ({ element, position: i + 1, is_captain: i === 5, is_vice_captain: i === 6 }));
    const r = teamLive(picks, null, ctx, typeOf);
    expect(r.captainUsed).toBe(ids[6]);
    expect(r.players.find((p) => p.id === ids[6])!.mult).toBe(2);
    // التبديل الأوتوماتيك: أول بنش مش حارس يحافظ على التشكيلة (دفاع 5 ← لسه 4-3-... صحيحة)
    expect(r.autoSubs).toEqual([{ out: dnp.id, in: defs[4]!.id }]);
    const tc = teamLive(picks, '3xc', ctx, typeOf);
    expect(tc.players.find((p) => p.id === ids[6])!.mult).toBe(3);
  });
});

describe('league live table = official standings after GW14', () => {
  const ctx = buildLive(14, d.live14, d.fixtures, teamOf);
  for (const [id, rows] of Object.entries(d.leagues)) {
    it(`league ${id}: totals and ranks match`, () => {
      // وقت الديدلاين: المجموع = الرسمي بعد الجولة − نقط الجولة + الـ hits
      const rivals: Rival[] = rows.map(([entry, name, player, , lastRank, total, eventTotal]) => {
        const e = d.picks[String(entry)]!;
        return { entry, name, player, rank: lastRank, prevTotal: total - eventTotal + e.hits, picks: originalPicks(e.picks, e.subs), chip: e.chip, hits: e.hits, transfers: e.transfers, chipsUsed: [] };
      });
      const table = leagueLive(rivals, ctx, typeOf);
      for (const [entry, , , rank, , total, eventTotal] of rows) {
        const r = table.find((x) => x.entry === entry)!;
        expect(r.total, `total ${entry}`).toBe(total);
        expect(r.gwPoints, `gw ${entry}`).toBe(eventTotal);
        expect(r.rank, `rank ${entry}`).toBe(rank);
      }
    });
  }
  it('insight: captains, chips, threats and differentials', () => {
    const rows = d.leagues['1311786']!;
    const rivals: Rival[] = rows.map(([entry, name, player, rank, , total]) => {
      const e = d.picks[String(entry)]!;
      return { entry, name, player, rank, prevTotal: total, picks: originalPicks(e.picks, e.subs), chip: e.chip, hits: e.hits, transfers: e.transfers, chipsUsed: [{ name: '3xc', event: 3 }] };
    });
    const me = rivals.find((r) => r.entry === 3502303) ?? rivals[0]!;
    const ins = leagueInsight(rivals, me, 14);
    expect(ins.members).toBe(rows.length);
    expect(ins.captains.reduce((a, c) => a + c.n, 0)).toBe(rows.length);
    const mine = new Set(me.picks.filter((p) => p.position <= 11).map((p) => p.element));
    expect(ins.threats.every((t) => !mine.has(t.id))).toBe(true);
    expect(ins.differentials.every((t) => mine.has(t.id) && t.eo < 0.3)).toBe(true);
    expect(ins.chipsLeft[0]!.chips).toEqual(['wildcard', 'freehit', 'bboost']);
  });
});

describe('chips left by half', () => {
  it('first half chips expire at GW19, second half starts fresh', () => {
    const used = [{ name: 'bboost', event: 1 }, { name: 'wildcard', event: 4 }];
    expect(chipsLeft(used, 15)).toEqual(['freehit', '3xc']);
    expect(chipsLeft(used, 20)).toEqual(['wildcard', 'freehit', 'bboost', '3xc']);
    expect(chipsLeft([...used, { name: 'wildcard', event: 22 }], 25)).toEqual(['freehit', 'bboost', '3xc']);
  });
});

describe('post-deadline review', () => {
  const plan: PlanSummary = {
    gw: 15, recommended: 'safe', moves: [{ out: 1, outName: 'A', in: 2, inName: 'B' }, { out: 3, outName: 'C', in: 4, inName: 'D' }], hits: 0, gain: 5,
    captain: { id: 10, name: 'Cap', xp: 6 }, vice: { id: 11, name: 'Vice', xp: 5 }, nextPoints: 50, options: [], chips: [], source: 'device', at: 0,
  } as unknown as PlanSummary;
  const team = (ids: number[], cap: number) => ({ event: 15, activeChip: null, squad: ids.map((id) => ({ id, name: `P${id}`, isCaptain: id === cap })) }) as unknown as TeamSummary;
  it('marks done moves, extra transfers and captain', () => {
    const r = reviewPlan(plan, team([2, 3, 10, 11, 99], 11), [1, 3, 10, 11, 50])!;
    expect(r.moves.map((m) => m.done)).toEqual([true, false]);
    expect(r.extra).toEqual([{ in: 99, name: 'P99' }]);
    expect(r.captain.ok).toBe(false);
    expect(r.followed).toBe(false);
    const ok = reviewPlan(plan, team([2, 4, 10, 11], 10), [1, 3, 10, 11])!;
    expect(ok.followed).toBe(true);
  });
  it('ignores a plan for another gameweek', () => {
    expect(reviewPlan({ ...plan, gw: 16 }, team([1], 1), null)).toBeNull();
  });
  it('plan saved after your transfers: only the captain is compared (D66)', () => {
    const r = reviewPlan({ ...plan, moves: [] }, team([2, 4, 10, 11, 99], 10), [1, 3, 10, 11, 50], true)!;
    expect(r.afterTransfers).toBe(true);
    expect(r.moves).toEqual([]);
    expect(r.extra).toEqual([]);
    expect(r.captain.ok).toBe(true);
    expect(r.followed).toBe(false);
    expect(reviewLine(r)).toBe('📋 الكابتن زي الخطة. التبديلات مش بتتقارن، لأن الخطة اتحسبت بعد ما سجّلت تبديلاتك');
  });
});

describe('match events for live notifications', () => {
  const gw14 = structuredClone(d.fixtures.filter((f) => f.event === 14));
  it('first pass reports everything once, second pass nothing new', () => {
    const fx = gw14.map((f) => ({ ...f, stats: f.stats.filter((s) => s.identifier !== 'bonus') }));
    const a = matchEvents({}, fx);
    expect(a.events.filter((e) => e.stat === 'goals_scored').length).toBeGreaterThan(10);
    expect(a.events.filter((e) => e.stat === 'bonus').length).toBeGreaterThanOrEqual(30);
    const b = matchEvents(a.next, fx);
    expect(b.events).toEqual([]);
  });
  it('a new goal is reported with its count', () => {
    const fx = gw14.map((f) => structuredClone(f));
    const base = matchEvents({}, fx).next;
    const goals = fx[0]!.stats.find((s) => s.identifier === 'goals_scored')!;
    const scorer = goals.h[0] ?? goals.a[0]!;
    scorer.value++;
    const r = matchEvents(base, fx);
    expect(r.events).toEqual([{ fixture: fx[0]!.id, element: scorer.element, stat: 'goals_scored', value: scorer.value, key: `${fx[0]!.id}:goals_scored:${scorer.element}:${scorer.value}` }]);
  });
  it('matchdays are Cairo dates where every match finished', () => {
    const fx = structuredClone(gw14);
    const days = finishedMatchdays(fx);
    expect(days.length).toBeGreaterThanOrEqual(2);
    fx[fx.length - 1]!.finished_provisional = false;
    fx[fx.length - 1]!.finished = false;
    expect(finishedMatchdays(fx).length).toBe(days.length - 1);
  });
});

describe('phase 3 alerts', () => {
  const ctx = buildLive(14, d.live14, d.fixtures, teamOf);
  const name = (id: number) => `P${id}`;
  const e = d.picks['3502303']!;
  const me = teamLive(originalPicks(e.picks, e.subs), e.chip, ctx, typeOf);
  it('matchday (10): points so far, captain, league ranks', () => {
    const a = buildMatchdayAlert(14, '2026-12-06', me, name, [{ id: 1, name: 'ريمونتادا', rank: 12, startRank: 11, size: 32 }], true);
    expect(a.title).toBe('⚽ لحد دلوقتي: 46 نقطة في الجولة 14');
    expect(a.body).toContain('الكابتن P');
    expect(a.body).toContain('ريمونتادا: 12 (⬇️ من 11)');
    expect(a.key).toBe('matchday:14:2026-12-06');
    expect(a.url).toBe('/live');
  });
  it('rivals (12): captains, my captain share, chips, threats', () => {
    const rows = d.leagues['365696']!;
    const rivals: Rival[] = rows.map(([entry, nm, player, rank, , total]) => {
      const x = d.picks[String(entry)]!;
      return { entry, name: nm, player, rank, prevTotal: total, picks: originalPicks(x.picks, x.subs), chip: x.chip, hits: x.hits, transfers: x.transfers, chipsUsed: [] };
    });
    const mine = rivals.find((r) => r.entry === 3502303)!;
    const ins = leagueInsight(rivals.filter((r) => r !== mine), mine, 14);
    const cap = mine.picks.find((p) => p.is_captain)!.element;
    const a = buildRivalsAlert(14, { id: 365696, name: 'ريمونتادا' }, ins, cap, name);
    expect(a.title).toBe('👀 ريمونتادا: الجولة 14');
    expect(a.body).toMatch(/🧢 الكباتن: P\d+ \d+%/);
    expect(a.body).toContain(`كابتنك P${cap}`);
    expect(a.detail).toContain('⚠️ عندهم ومش عندك');
    expect(a.url).toBe('/league?id=365696');
  });
  it('live (9): one push for several events, captain marked', () => {
    const a = buildLiveAlert(15, [
      { fixture: 1, element: 10, stat: 'goals_scored', value: 1, key: 'a', mult: 2 },
      { fixture: 1, element: 11, stat: 'bonus', value: 3, key: 'b', mult: 1 },
    ], name)!;
    expect(a.title).toBe('⚽ جول: P10 (الكابتن) و1 أحداث تانية');
    expect(a.body).toContain('⭐ بونص مبدئي +3: P11');
    expect(buildLiveAlert(15, [], name)).toBeNull();
  });
});
