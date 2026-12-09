import { describe, expect, it } from 'vitest';
import { leagueCaptain, leagueStance, standingsPages, transferLeagueLabel } from '../src/index';

describe('اللعب على الدوري (المرحلة 8)', () => {
  it('المرحلة 9: الدوري الكبير بيجيب الصفحة الأولى وصفحتك بس (طلبين بالكتير)', () => {
    expect(standingsPages(null)).toEqual([1]);
    expect(standingsPages(12)).toEqual([1]);
    expect(standingsPages(50)).toEqual([1]);
    expect(standingsPages(51)).toEqual([1, 2]);
    expect(standingsPages(1234)).toEqual([1, 25]);
    // ترتيبك 75 في دوري 120: الأول من الصفحة 1 وانت من الصفحة 2، والحسبة شغالة
    const rows = [{ entry: 1, total: 900, rank: 1 }, { entry: 2, total: 890, rank: 2 }, { entry: 99, total: 800, rank: 75 }];
    expect(leagueStance(rows, 99, 15)).toMatchObject({ mode: 'chase', rank: 75, behind: 100 });
  });
  const rows = [
    { entry: 1, total: 900, rank: 1 },
    { entry: 2, total: 880, rank: 2 },
    { entry: 3, total: 870, rank: 3 },
  ];
  it('متقدم لو الأول، بتطارد لو متأخر كتير، وفي النص لو قريب', () => {
    expect(leagueStance(rows, 1, 15)).toMatchObject({ mode: 'lead', rank: 1, ahead: 20, behind: 0, gwsLeft: 24 });
    // متأخر 30 وفاضل 24 جولة (الحد 12) ← بتطارد
    expect(leagueStance(rows, 3, 15)).toMatchObject({ mode: 'chase', behind: 30 });
    // متأخر 20 وفاضل 24 (الحد 12) ← بتطارد؛ لو متأخر 10 بس ← في النص
    expect(leagueStance([...rows.slice(0, 1), { entry: 2, total: 890, rank: 2 }, rows[2]!], 2, 15)!.mode).toBe('mid');
    // آخر الموسم الحد بيقل لـ 8
    expect(leagueStance([...rows.slice(0, 1), { entry: 2, total: 890, rank: 2 }, rows[2]!], 2, 36)!.mode).toBe('chase');
    expect(leagueStance(rows, 99, 15)).toBeNull();
  });

  // هالاند: 7 متوقع و EO 1.6 (أغلبهم كابتن)، صلاح: 6.6 و EO 0.3، بالمر: 5.5 و EO 0.1
  const cands = [
    { id: 10, xp: 7, hi: 16 },
    { id: 20, xp: 6.6, hi: 15 },
    { id: 30, xp: 5.5, hi: 14 },
  ];
  const eo = new Map([[10, 1.6], [20, 0.3], [30, 0.1]]);
  it('متقدم: الكابتن اللي معظمهم ماسكينه (حتى لو مش الأعلى بفرق صغير)', () => {
    const r = leagueCaptain(cands, new Map([[10, 0.9], [20, 1.5], [30, 0.1]]), 'lead')!;
    expect(r.pick.id).toBe(20);
    expect(r.cost).toBe(0.4);
    expect(r.pick.label).toBe('protect');
  });
  it('بتطارد: الديفرنشال اللي سقفه عالي، والحسبة: لو جاب السقف بتكسب (2 − EO) × السقف', () => {
    const r = leagueCaptain(cands, eo, 'chase')!;
    expect(r.pick.id).toBe(20);
    expect(r.pick.swingIfCaptain).toBeCloseTo((2 - 0.3) * 15);
    expect(r.pick.label).toBe('close');
    // بالمر أقل EO بس متوقعه أقل بأكتر من 0.8 ← مش داخل
    expect(r.options.find((o) => o.id === 30)!.label).toBe('close');
  });
  it('في النص: الأعلى في المتوقع، ولو مش كابتنك وجاب بتخسر (EO − 1) × السقف', () => {
    const r = leagueCaptain(cands, eo, 'mid')!;
    expect(r.pick.id).toBe(10);
    expect(r.cost).toBe(0);
    expect(r.pick.swingIfNot).toBeCloseTo((1 - 1.6) * 16);
  });
  it('علامة الداخلين', () => {
    expect(transferLeagueLabel(10, eo).label).toBe('protect');
    expect(transferLeagueLabel(30, eo).label).toBe('close');
    expect(transferLeagueLabel(20, eo).label).toBeNull();
  });
});
