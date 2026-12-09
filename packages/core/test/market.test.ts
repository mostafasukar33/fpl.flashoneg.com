import { describe, expect, it } from 'vitest';
import { fixtureContext, goalsFromOdds, marketByFixture, matchRates, outcomeProbs, parseOddsCsv, type Fixture, type TeamStrength } from '../src/index';

/** أسعار "عادلة" من أهداف معروفة، وبعدين بهامش شركة 5% */
function oddsFor(lh: number, la: number, margin = 1.05) {
  const p = outcomeProbs(lh, la);
  const d = 1 - p.h - p.a;
  return { h: 1 / (p.h * margin), d: 1 / (d * margin), a: 1 / (p.a * margin), over: 1 / (p.over * margin), under: 1 / ((1 - p.over) * margin) };
}

describe('أسعار المراهنات ← أهداف متوقعة (D31)', () => {
  it('بيرجّع الأهداف اللي الأسعار اتعملت منها، حتى مع هامش الشركة', () => {
    for (const [lh, la] of [[1.8, 0.9], [1.2, 1.3], [2.6, 0.7], [0.8, 1.9]] as const) {
      const [h, a] = goalsFromOdds(oddsFor(lh, la));
      expect(Math.abs(h - lh)).toBeLessThan(0.03);
      expect(Math.abs(a - la)).toBeLessThan(0.03);
    }
  });
  it('من غير أسعار الأهداف (أكتر/أقل من 2.5) بيشتغل على الفوز والخسارة بس', () => {
    const o = oddsFor(1.6, 1.0);
    const [h, a] = goalsFromOdds({ h: o.h, d: o.d, a: o.a });
    expect(h).toBeGreaterThan(a);
    expect(Math.abs(h - 1.6)).toBeLessThan(0.15);
  });
  it('بيقرا ملف football-data: الدوري الإنجليزي بس، وBOM، والسنة برقمين، ومتوسط السوق أو Bet365 لو مش موجود', () => {
    const csv = '﻿Div,Date,Time,HomeTeam,AwayTeam,B365H,B365D,B365A,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5\n'
      + 'E0,12/12/2026,15:00,Man United,Tottenham,2.1,3.5,3.4,2.0,3.6,3.5,1.7,2.2\n'
      + 'E1,12/12/2026,15:00,QPR,Wolves,2.5,3.2,2.9,,,,,\n'
      + 'E0,13/12/26,14:00,Arsenal,Coventry,1.2,7,13,,,,,\n';
    const r = parseOddsCsv(csv);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ date: '2026-12-12', home: 'Man United', away: 'Tottenham', h: 2.0, over: 1.7 });
    expect(r[1]).toMatchObject({ date: '2026-12-13', h: 1.2, over: undefined });
  });
  it('بيربط بالماتشات بالأسماء (Man United = Man Utd، Tottenham = Spurs) واليوم ± يوم', () => {
    const rows = parseOddsCsv('Div,Date,HomeTeam,AwayTeam,AvgH,AvgD,AvgA\nE0,12/12/2026,Man United,Tottenham,2.0,3.6,3.5\nE0,20/12/2026,Arsenal,Chelsea,1.8,3.8,4.2\n');
    const fx: Fixture[] = [
      { id: 10, event: 16, kickoff: '2026-12-12T23:30:00Z', home: 1, away: 2, hs: null, as: null, finished: false },
      { id: 11, event: 16, kickoff: '2026-12-12T15:00:00Z', home: 2, away: 1, hs: null, as: null, finished: false },
      { id: 12, event: 17, kickoff: '2026-12-27T15:00:00Z', home: 3, away: 4, hs: null, as: null, finished: false },
    ];
    const m = marketByFixture(rows, fx, { 1: 'Man Utd', 2: 'Spurs', 3: 'Arsenal', 4: 'Chelsea' });
    expect(Object.keys(m)).toEqual(['10']);
    expect(m[10]![0]).toBeGreaterThan(m[10]![1]);
  });
  it('الدمج: وزن 0 = موديلنا، ووزن الدفاع 1 = السوق في الأهداف المتقبلة والكلين شيت بس', () => {
    const s: TeamStrength = { mu: 0.2, home: 0.2, att: { 1: 0.3, 2: -0.1 }, def: { 1: 0.2, 2: 0 }, upTo: 10 } as TeamStrength;
    const fx: Fixture = { id: 5, event: 11, kickoff: null, home: 1, away: 2, hs: null, as: null, finished: false };
    const r = matchRates(s, 1, 2);
    const plain = fixtureContext(s, 1, fx);
    expect(fixtureContext(s, 1, fx, [2.5, 0.5], 0, 0)).toEqual(plain);
    const d = fixtureContext(s, 1, fx, [2.5, 0.5], 0, 1);
    expect(d.lamFor).toBeCloseTo(r.home, 10);
    expect(d.lamAg).toBeCloseTo(0.5, 10);
    expect(d.pCS).toBeCloseTo(Math.exp(-0.5), 10);
    const half = fixtureContext(s, 2, fx, [2.5, 0.5], 0.5, 0.5);
    expect(half.lamFor).toBeCloseTo(Math.sqrt(r.away * 0.5), 10);
    expect(half.lamAg).toBeCloseTo(Math.sqrt(r.home * 2.5), 10);
  });
});
