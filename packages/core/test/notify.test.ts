import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildPlanChangeAlert,
  planLine,
  type PlanSummary,
  buildDeadlineAlert,
  buildPriceAlert,
  buildReportAlert,
  composePushes,
  detectRiskChanges,
  detectStatusChanges,
  priceMoves,
  teamIssues,
  type Alert,
} from '../src/notify/alerts';
import { cairoMinutes, isQuiet, quietEndsAt } from '../src/notify/quiet';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/notify/settings';
import { buildTeamSummary } from '../src/fpl/team';
import { summarizeBootstrapHead, type PlayerSlim } from '../src/fpl/types';

const fx = JSON.parse(readFileSync(new URL('./fixtures/team/team-3502303-gw14.json', import.meta.url), 'utf8'));
const boot = summarizeBootstrapHead(fx.head);
const players = new Map<number, PlayerSlim>(fx.players.map((p: PlayerSlim) => [p.id, p]));
const team = buildTeamSummary({ entry: fx.entry, history: fx.history, transfers: fx.transfers, picks: fx.picks, players, boot });

const P = (o: Partial<PlayerSlim>): PlayerSlim => ({
  id: 1, web_name: 'Salah', team: 12, element_type: 3, now_cost: 130, cost_change_start: 0, cost_change_event: 0, status: 'a',
  chance_of_playing_next_round: null, chance_of_playing_this_round: null, news: '', news_added: null, selected_by_percent: '30',
  form: '5', ep_next: '6', event_points: 0, total_points: 80, price_change_projections: [], scout_risks: [], ...o,
});

describe('quiet hours (Africa/Cairo)', () => {
  const q = { enabled: true, start: '00:00', end: '08:00' };
  it('uses Cairo local time (UTC+2 in December)', () => {
    expect(cairoMinutes(Date.parse('2026-12-10T22:30:00Z'))).toBe(30); // 00:30 القاهرة
    expect(isQuiet(Date.parse('2026-12-10T22:30:00Z'), q)).toBe(true);
    expect(isQuiet(Date.parse('2026-12-10T06:00:00Z'), q)).toBe(false); // 08:00 القاهرة
    expect(isQuiet(Date.parse('2026-12-10T20:00:00Z'), q)).toBe(false); // 22:00
  });
  it('handles summer time (UTC+3)', () => {
    expect(cairoMinutes(Date.parse('2026-07-01T21:30:00Z'))).toBe(30);
  });
  it('wraps around midnight and computes when it ends', () => {
    const w = { enabled: true, start: '23:00', end: '07:00' };
    expect(isQuiet(Date.parse('2026-12-10T21:30:00Z'), w)).toBe(true); // 23:30
    expect(quietEndsAt(Date.parse('2026-12-10T21:30:00Z'), w)).toBe(Date.parse('2026-12-11T05:00:00Z')); // 07:00 القاهرة
    expect(quietEndsAt(Date.parse('2026-12-11T10:00:00Z'), w)).toBe(Date.parse('2026-12-11T10:00:00Z'));
    expect(isQuiet(Date.parse('2026-12-10T21:30:00Z'), { ...w, enabled: false })).toBe(false);
  });
});

describe('settings', () => {
  it('fills defaults and rejects garbage', () => {
    const s = normalizeSettings({ teamId: 'x', leagues: [1, 1, -3, 2.5, 5], quiet: { start: '25:00', end: '07:30' }, notify: { price: false, bogus: true }, ftOverride: { event: 15, value: 9 } });
    expect(s.teamId).toBeNull();
    expect(s.leagues).toEqual([1, 5]);
    expect(s.quiet).toEqual({ enabled: true, start: '00:00', end: '07:30' });
    expect(s.notify.price).toBe(false);
    expect(s.notify.deadline24).toBe(true);
    expect(s.ftOverride).toBeNull();
    expect(normalizeSettings({ ftOverride: { event: 15, value: 5 } }).ftOverride).toEqual({ event: 15, value: 5 });
    expect(DEFAULT_SETTINGS.notify.deadline2).toBe(true);
  });
});

describe('injury / status alerts (4)', () => {
  it('alerts on a status change with news, chance and gameweek', () => {
    const prev = new Map([[1, P({})]]);
    const cur = new Map([[1, P({ status: 'd', chance_of_playing_next_round: 75, news: 'Knock - 75% chance of playing' })]]);
    const a = detectStatusChanges(prev, cur, [1], 15);
    expect(a).toHaveLength(1);
    expect(a[0]!.title).toBe('🚑 Salah: مشكوك فيه 75%');
    expect(a[0]!.body).toContain('خبطة، احتمال يلعب 75%');
    expect(a[0]!.body).toContain('الجولة 15');
    expect(a[0]!.urgency).toBe('high');
  });
  it('same data = same key (dedup), recovery = new alert, untracked = nothing', () => {
    const prev = new Map([[1, P({ status: 'd', chance_of_playing_next_round: 75, news: 'Knock' })]]);
    const same = detectStatusChanges(prev, new Map([[1, P({ status: 'd', chance_of_playing_next_round: 75, news: 'Knock' })]]), [1], 15);
    expect(same).toHaveLength(0);
    const rec = detectStatusChanges(prev, new Map([[1, P({ chance_of_playing_next_round: 100 })]]), [1], 15);
    expect(rec[0]!.title).toBe('✅ Salah رجع متاح');
    expect(detectStatusChanges(prev, new Map([[1, P({ status: 'i' })]]), [2], 15)).toHaveLength(0);
  });
});

describe('scout_risks (7)', () => {
  it('handles every risk type, only when new', () => {
    const prev = new Map([[1, P({ scout_risks: [] })]]);
    const cur = new Map([
      [
        1,
        P({
          scout_risks: [
            { property: 'suspension_risk', notes: '4 yellow cards', gameweek: null },
            { property: 'loan_ineligible', notes: 'parent club', gameweek: 16 },
            { property: 'international_duty', notes: 'AFCON', gameweek: 18 },
          ],
        }),
      ],
    ]);
    const a = detectRiskChanges(prev, cur, [1]);
    expect(a.map((x) => x.title)).toEqual(['🟨 Salah على إنذار', '🚫 Salah مش هيلعب الجولة 16', '⚠️ Salah: international duty (الجولة 18)']);
    expect(detectRiskChanges(cur, cur, [1])).toHaveLength(0);
  });
});

describe('price alerts (6)', () => {
  const proj = (likelihood: number, pct: string) => [{ offset: 0, projected_percent: pct, likelihood }];
  it('tells whether a fall really hurts the selling price', () => {
    const cur = new Map([
      [1, P({ id: 1, web_name: 'A', now_cost: 53, price_change_projections: proj(-4, '-97') })], // اشتريته 50: بيع 51 ← 51
      [2, P({ id: 2, web_name: 'B', now_cost: 60, price_change_projections: proj(-5, '-101') })], // اشتريته 65: بيع 60 ← 59
      [3, P({ id: 3, web_name: 'C', now_cost: 70, price_change_projections: proj(-2, '-30') })], // احتمال ضعيف
      [4, P({ id: 4, web_name: 'W', now_cost: 80, price_change_projections: proj(3, '60') })], // متابعة هيعلى
      [5, P({ id: 5, web_name: 'X', now_cost: 80, price_change_projections: proj(-4, '-99') })], // متابعة هينزل: مش مهم
    ]);
    const moves = priceMoves(cur, new Map([[1, 50], [2, 65], [3, 70]]), [4, 5]);
    expect(moves.map((m) => [m.name, m.dir, m.sellNow, m.sellAfter])).toEqual([
      ['B', 'down', 60, 59],
      ['A', 'down', 51, 51],
      ['W', 'up', undefined, undefined],
    ]);
    const a = buildPriceAlert(moves, '2026-12-10T00:00:00Z')!;
    expect(a.title).toBe('💸 B هينزل الليلة');
    expect(a.body).toContain('فلوس بيعك من 6.0 لـ 5.9');
    expect(a.body).toContain('مش هيأثر على فلوس بيعك (5.1)');
    expect(a.body).toContain('في المتابعة');
    expect(a.expiresAt).toBe(Date.parse('2026-12-10T00:00:00Z'));
    expect(a.key.startsWith('price:2026-12-10:')).toBe(true);
    expect(buildPriceAlert([], '2026-12-10T00:00:00Z')).toBeNull();
  });
  it('D39: تبديلة في الخطة ← اشتري قبل ما يعلى / بيع قبل ما ينزل، واللي مش في الخطة كلام عادي', () => {
    const cur = new Map([
      [1, P({ id: 1, web_name: 'Out', now_cost: 60, price_change_projections: proj(-4, '-99') })], // هبيعه وهينزل
      [7, P({ id: 7, web_name: 'In', now_cost: 75, price_change_projections: proj(4, '98') })], // هشتريه وهيعلى (مش في المتابعة)
      [8, P({ id: 8, web_name: 'Other', now_cost: 75, price_change_projections: proj(4, '98') })], // هيعلى بس مش في الخطة ولا المتابعة
      [9, P({ id: 9, web_name: 'Cheap', now_cost: 45, price_change_projections: proj(-4, '-99') })], // هشتريه بس هينزل: استنى مش لازم النهارده
    ]);
    const moves = priceMoves(cur, new Map([[1, 65]]), [], 0.5, [{ out: 1, in: 7 }, { out: 1, in: 9 }]);
    expect(moves.map((m) => [m.name, m.planned])).toEqual([['Out', 'sell'], ['In', 'buy']]);
    const a = buildPriceAlert(moves, '2026-12-10T00:00:00Z')!;
    expect(a.title).toBe('⏰ 2 تبديلات في خطتك سعرها هيتغير الليلة');
    expect(a.urgency).toBe('high');
    expect(a.body).toContain('بيع Out النهارده قبل ما يرخص (هتكسب 0.1 زيادة: 6.0 بدل 5.9)');
    expect(a.body).toContain('لو هتجيب In، جيبه النهارده قبل ما يغلى 0.1');
    const one = buildPriceAlert(priceMoves(cur, new Map(), [], 0.5, [{ out: 1, in: 7 }]), '2026-12-10T00:00:00Z')!;
    expect(one.title).toBe('🛒 جيب In النهارده قبل ما يغلى');
    // من غير خطة: نفس الكلام القديم
    expect(priceMoves(cur, new Map([[1, 65]]), [8]).every((m) => !m.planned)).toBe(true);
  });
  it('skips locked prices', () => {
    const cur = new Map([[1, P({ now_cost: 53, price_change_locked_until: '2026-12-12T00:00:00Z', price_change_projections: proj(-5, '-100') })]]);
    expect(priceMoves(cur, new Map([[1, 50]]), [])).toHaveLength(0);
  });
});

describe('deadline reminders (1 & 2) on the real team', () => {
  it('24h: free transfers, doubts, captain, bypasses quiet hours', () => {
    const { alert, issues } = buildDeadlineAlert('deadline24', 15, '2026-12-12T13:30:00Z', team, players);
    expect(alert.key).toBe('deadline24:15');
    expect(alert.bypassQuiet).toBe(true);
    expect(alert.urgency).toBe('high');
    expect(alert.title).toContain('الجولة 15');
    expect(alert.body).toContain('4 تبديلات مجانية');
    expect(alert.body).toContain('الكابتن');
    expect(alert.detail).toContain('فلوس البيع الحقيقية');
    expect(alert.expiresAt).toBe(Date.parse('2026-12-12T13:30:00Z'));
    expect(Array.isArray(issues)).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(alert)).length).toBeLessThan(3000);
  });
  it('2h: shows what changed since the 24h reminder', () => {
    const { alert } = buildDeadlineAlert('deadline2', 15, '2026-12-12T13:30:00Z', team, players, ['Someone مصاب 0%']);
    expect(alert.key).toBe('deadline2:15');
    expect(alert.body).toContain('اتغير');
    expect(alert.body).toContain('✓ Someone');
  });
  it('without a team it still reminds', () => {
    const { alert } = buildDeadlineAlert('deadline24', 15, '2026-12-12T13:30:00Z', null, players);
    expect(alert.body).toContain('Team ID');
  });
  it('team issues mention chips that expire at GW19', () => {
    const issues = teamIssues(team, players, 15);
    expect(issues.some((i) => i.kind === 'chip_expiring' && i.text.includes('19'))).toBe(true);
    // المرحلة 8: قبلها بجولة "متوسط"، وفي آخر جولة "آخر فرصة" بأعلى أهمية
    expect(teamIssues(team, players, 18).filter((i) => i.kind === 'chip_expiring').every((i) => i.level === 'medium')).toBe(true);
    const last = teamIssues(team, players, 19).filter((i) => i.kind === 'chip_expiring');
    expect(last.length).toBeGreaterThan(0);
    expect(last.every((i) => i.level === 'high' && i.text.startsWith('آخر فرصة'))).toBe(true);
  });
});

describe('gameweek report (11)', () => {
  it('points vs average, rank movement and followed leagues', () => {
    const a = buildReportAlert(14, team, players, 52, [1311786, 365696, 268773]);
    expect(a.title).toBe('📊 الجولة 14: 46 نقطة (-6 عن المتوسط)');
    expect(a.body).toContain('1,094,303');
    expect(a.body).toContain('فانتازي المتنمرين: 5');
    expect(a.detail).toContain('الكابتن');
    expect(a.key).toBe('report:14:3502303');
  });
});

describe('batching', () => {
  const mk = (type: Alert['type'], title: string): Alert => ({ type, key: title, title, body: 'b', url: '/x', urgency: 'normal' });
  it('one alert = itself, many = one notification, deadline always separate', () => {
    expect(composePushes([mk('injury', 'a')], 1, 0)).toEqual([{ title: 'a', body: 'b', url: '/x', tag: 'fpl-injury', badge: 1, ts: 0 }]);
    const many = composePushes([mk('injury', 'a'), mk('risk', 'b'), mk('deadline24', 'd')], 3, 0);
    expect(many).toHaveLength(2);
    expect(many[0]!.tag).toBe('fpl-deadline');
    expect(many[1]!.title).toBe('🔔 2 تنبيهات جديدة');
    expect(many[1]!.url).toBe('/inbox');
    expect(many[1]!.tag).toBe('fpl-batch');
    expect(composePushes([mk('injury', 'a'), mk('injury', 'c')], 2, 0)[0]!.tag).toBe('fpl-injury');
  });
});

describe('plan in notifications (5, and 1/2 with the plan)', () => {
  const team = buildTeamSummary({ entry: fx.entry, history: fx.history, transfers: fx.transfers, picks: fx.picks, players, boot });
  const plan: PlanSummary = {
    gw: 15, recommended: 'safe', hits: 0, gain: 6.4, nextPoints: 55.2, source: 'server', at: '2026-12-11T12:00:00Z', options: [],
    moves: [{ out: 8, outName: 'Calafiori', in: 4, inName: 'Gabriel' }],
    captain: { id: 411, name: 'Haaland', xp: 5.5 }, vice: { id: 115, name: 'De Cuyper', xp: 4.7 },
    chips: [{ chip: '3xc', gw: 15, gain: 7.1, stopEvent: 19 }],
  };
  it('the 24h reminder carries the transfer, the captain and a chip worth playing', () => {
    const { alert } = buildDeadlineAlert('deadline24', 15, '2026-12-12T13:30:00Z', team, players, undefined, plan);
    expect(alert.body).toContain('🔁 Gabriel مكان Calafiori · +6.4 على 6 جولات');
    expect(alert.body).toContain('🧢 الكابتن: Haaland (5.5)، والنايب De Cuyper');
    expect(alert.body).toContain('🎟️ العب التريبل كابتن الجولة دي (+7.1)');
    expect(alert.detail).toContain('المتوقع الجولة دي: 55.2 نقطة');
    expect(alert.bypassQuiet).toBe(true);
  });
  it('المرحلة 8: خطة الشيبس من الموبايل: الشيبة اللي في الخطة حتى لو مكسبها صغير، ولو مش الجولة دي: الجاية', () => {
    const planned: PlanSummary = { ...plan, chipsPlanned: true, chips: [{ chip: 'freehit', gw: 15, gain: 3.2, stopEvent: 19 }, { chip: '3xc', gw: 18, gain: 8, stopEvent: 19 }] };
    expect(buildDeadlineAlert('deadline24', 15, '2026-12-12T13:30:00Z', team, players, undefined, planned).alert.body).toContain('🎟️ العب الفري هيت الجولة دي (+3.2)');
    const later: PlanSummary = { ...planned, chips: planned.chips.slice(1) };
    expect(buildDeadlineAlert('deadline24', 15, '2026-12-12T13:30:00Z', team, players, undefined, later).alert.body).toContain('🎟️ الشيبة الجاية في الخطة: التريبل كابتن في الجولة 18');
  });
  it('a plan for another gameweek is ignored; rolling says so', () => {
    const { alert } = buildDeadlineAlert('deadline24', 16, '2026-12-19T11:00:00Z', team, players, undefined, plan);
    expect(alert.body).not.toContain('Gabriel');
    expect(planLine({ ...plan, moves: [] })).toBe('💾 خزّن التبديلة');
    expect(planLine({ ...plan, hits: 1 })).toContain('(-4)');
  });
  it('notification 5 only when the captain or the transfers really change, with old/new and the reason', () => {
    expect(buildPlanChangeAlert(null, plan, 0)).toBeNull();
    expect(buildPlanChangeAlert(plan, { ...plan, gain: 7 }, 0)).toBeNull();
    expect(buildPlanChangeAlert(plan, { ...plan, gw: 16 }, 0)).toBeNull();
    const cap = buildPlanChangeAlert(plan, { ...plan, captain: { id: 99, name: 'Salah', xp: 6.1 } }, Date.parse('2026-12-12T13:30:00Z'), 'Haaland: Knock - 75%')!;
    expect(cap.type).toBe('plan');
    expect(cap.body).toContain('🧢 الكابتن: Salah (6.1) بدل Haaland');
    expect(cap.body).toContain('السبب: Haaland: Knock - 75%');
    expect(cap.url).toBe('/plan');
    expect(cap.bypassQuiet).toBe(false);
    const mv = buildPlanChangeAlert(plan, { ...plan, moves: [{ out: 8, outName: 'Calafiori', in: 5, inName: 'Saliba' }] }, 0)!;
    expect(mv.body).toContain('Saliba مكان Calafiori');
    expect(mv.body).toContain('بدل: Gabriel مكان Calafiori');
    // نفس الخطة الجديدة = نفس المفتاح (منع التكرار لو رجعت واتغيرت تاني)
    expect(buildPlanChangeAlert(plan, { ...plan, moves: [{ out: 8, outName: 'Calafiori', in: 5, inName: 'Saliba' }] }, 0)!.key).toBe(mv.key);
  });
  it('plan settings are validated (risk, lock/ban lists, bank reserve)', () => {
    const s = normalizeSettings({ plan: { risk: 'bold', locked: [411, 411, 'x', 99999], banned: [5], reserve: 15 } });
    expect(s.plan).toEqual({ risk: 'bold', locked: [411], banned: [5], reserve: 15 });
    expect(normalizeSettings({ plan: { risk: 'crazy', reserve: 500 } }).plan).toEqual(DEFAULT_SETTINGS.plan);
    // إعدادات قديمة من غير plan بتتكمل بالافتراضي
    const old = structuredClone(DEFAULT_SETTINGS) as any;
    delete old.plan;
    delete old.notify.plan;
    expect(normalizeSettings({}, old).plan).toEqual(DEFAULT_SETTINGS.plan);
    expect(normalizeSettings({}, old).notify.plan).toBe(true);
  });
});
