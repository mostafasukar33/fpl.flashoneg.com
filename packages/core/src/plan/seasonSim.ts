/**
 * محاكي الموسم (المرحلة 8، القاعدة الذهبية رقم 4): المساعد بيلعب موسم من المواسم اللي فاتت جولة بجولة
 * من فريق بداية واقعي، وبنقارن مجموع النقط الحقيقية بطرق بسيطة.
 *
 * كل جولة: الموديل بيتوقع من الجولات اللي قبلها بس (نفس الـ backtest)، والمساعد بيقرر التبديلات والكابتن والشيبس،
 * وبعدين بنحسب النقط الحقيقية بالتبديل الأوتوماتيكي (البنش) والنايب لو الكابتن ما لعبش.
 *
 * حدود معلنة: مفيش أخبار إصابات في البيانات التاريخية (الموديل بيشوف الدقايق اللي فاتت بس)، والشيبس بقواعد الموسم
 * الحالي (نسختين: الجولات 1–19 و20–38) لكل المواسم.
 */
import { chooseV2, leaders, reviseMinutes } from './decisionV2';
import { cautiousChoice } from './review';
import type { Plan, PlanOption } from './solver';
import type { Projection } from '../model/predict';
import type { PlayerSlim } from '../fpl/types';
import { emptyFeatures, addGameweek } from '../model/features';
import { fitTeamStrength } from '../model/teams';
import { project } from '../model/predict';
import { PARAMS, type ModelParams } from '../model/params';
import { teamAt, type ModelDataset } from '../model/backtest';
import { POSITION_BY_TYPE, type Position } from '../scoring/points';
import { sellingPrice } from '../rules/transfers';
import { bestLineup, planNext, type PlanInput, type PlanPlayer, type Risk } from './solver';
import { bestSquad, chipValues, fixtureCounts, seasonChipPlan, wcSignals, type ChipName, type ChipWindow, type WcSignals } from './chips';
import { planNextMilp, type LpSolver } from './milp';

export type ChipPolicy = 'none' | 'planner' | 'naive';

export interface SimOptions {
  cautious?: boolean;
  experiment?: { decision: boolean; minutes: boolean; captain: boolean };
  // المقارنة التاريخية من غير معلومات آخر الموسم أو أسعار من المستقبل.
  historicalOnly?: boolean;
  observeScore?: (gw: number, netVsHold: number, captainBonus: number) => void;
  observeForecast?: (gw: number, players: PlanPlayer[]) => void;
  observe?: (input:PlanInput, plan:Plan, option:PlanOption, proj:Projection[])=>void;
  from?: number;
  to?: number;
  /** التبديلات: المساعد، ولا من غير تبديلات خالص */
  transfers?: 'assistant' | 'none';
  chips?: ChipPolicy;
  risk?: Risk;
  params?: ModelParams;
  solver?: LpSolver | null;
  /** حجم بحث المساعد (أصغر = أسرع) */
  beam?: number;
  candidates?: number;
  /** تجارب المرحلة 9 على المساعد: الهامش، والجريء كاقتراح، وقيمة التخزين */
  plan?: Pick<PlanInput, 'hitMargin' | 'recommendBold' | 'ftValues'>;
  /**
   * المرحلة 9 (د): بداية عشوائية واقعية. توقع كل لاعب بيتضرب في رقم عشوائي ثابت (لوغاريتمي، الانحراف startNoise)
   * قبل ما نبني أحسن 15 بـ 100 مليون، فكل seed بيدي فريق بداية مختلف بس معقول. من غيره: أحسن 15 بالظبط (زي المرحلة 8).
   */
  startSeed?: number;
  /** المرحلة 9 (ج): بدل WC_SCALE، والبنش بوست بعد الوايلد كارد (D43) */
  wcScale?: number;
  bbAfterWc?: boolean;
  /** المرحلة 9: من غير -4 لو خطة الشيبس فيها وايلد كارد أو فري هيت خلال الجولات دي (الـ -4 بتروح على الفاضي) */
  noHitsBeforeChip?: number;
  /** المرحلة 9 (ج): الشيبة دي تتلعب في الجولة دي بالعافية (عشان نقيس مكسبها الحقيقي قدام من غيرها) */
  forceChip?: { chip: ChipName; gw: number };
  startNoise?: number;
  /** المرحلة 10 (ج): التبديلات بالـ MILP زي الموبايل (planNextMilp) بدل الـ beam بس. محتاج solver */
  milp?: boolean;
  /** الشيبس المتاحة (الافتراضي: نسختين بقواعد الموسم الحالي) */
  chipWindows?: ChipWindow[];
  /**
   * "نفس المسار": الشيبس مش بتغير الفريق ولا التبديلات (من غير وايلد كارد)، ومكسب كل شيبة بيتحسب لوحده بالنقط الحقيقية
   * في جولتها. كده المقارنة بين طريقتين للشيبس مفيهاش عشوائية المسار (D37).
   */
  separable?: boolean;
}

export interface SimGw {
  gw: number;
  points: number;
  hits: number;
  moves: number;
  chip: ChipName | null;
  captain: number;
}

export interface SeasonSimResult {
  total: number;
  gws: SimGw[];
  hits: number;
  transfers: number;
  chips: { chip: ChipName; gw: number; points: number; gain?: number }[];
  /** "نفس المسار": مجموع مكسب الشيبس بالنقط الحقيقية */
  chipGain: number;
  /** forceChip وايلد كارد: الفرق المتوقع على 8 جولات قبل الضرب في WC_SCALE */
  wcEstimate?: number;
  /** forceChip وايلد كارد: الحاجات التانية اللي كانت معروفة وقتها (المرحلة 10، ب) */
  wcSignals?: WcSignals;
}

export const DEFAULT_CHIPS: ChipWindow[] = [
  { name: 'wildcard', startEvent: 2, stopEvent: 19 },
  { name: 'freehit', startEvent: 2, stopEvent: 19 },
  { name: 'bboost', startEvent: 1, stopEvent: 19 },
  { name: '3xc', startEvent: 1, stopEvent: 19 },
  { name: 'wildcard', startEvent: 20, stopEvent: 38 },
  { name: 'freehit', startEvent: 20, stopEvent: 38 },
  { name: 'bboost', startEvent: 20, stopEvent: 38 },
  { name: '3xc', startEvent: 20, stopEvent: 38 },
];

interface Holding {
  id: number;
  buy: number;
}

/** التبديل الأوتوماتيكي: الأساسي اللي ما لعبش يتبدل بأول واحد في البنش لعب، لو التشكيلة لسه صحيحة */
export function autoSubs(xi: number[], bench: number[], played: (id: number) => boolean, posOf: (id: number) => Position): number[] {
  const out = xi.slice();
  const used = new Set<number>();
  const count = (arr: number[], p: Position) => arr.filter((x) => posOf(x) === p).length;
  const MIN: Record<Position, number> = { GKP: 1, DEF: 3, MID: 2, FWD: 1 };
  for (let k = 0; k < out.length; k++) {
    const id = out[k]!;
    if (played(id)) continue;
    for (const b of bench) {
      if (used.has(b) || !played(b)) continue;
      const pb = posOf(b);
      const pi = posOf(id);
      if ((pi === 'GKP') !== (pb === 'GKP')) continue;
      const next = out.slice();
      next[k] = b;
      if ((['DEF', 'MID', 'FWD'] as Position[]).every((p) => count(next, p) >= MIN[p] || count(next, p) >= count(out, p))) {
        out[k] = b;
        used.add(b);
        break;
      }
    }
  }
  return out;
}

/** "أول دبل": الطريقة البسيطة اللي بنقارن بيها — كل شيبة في أول جولة مناسبة في مداها */
export function naiveChipGw(name: ChipName, w: ChipWindow, counts: Record<number, Record<number, number>>, taken: Set<number>, from: number): number {
  const range: number[] = [];
  for (let g = Math.max(w.startEvent, from); g <= w.stopEvent; g++) if (!taken.has(g)) range.push(g);
  const isDouble = (g: number) => Object.values(counts[g] ?? {}).some((c) => c >= 2);
  const blanks = (g: number) => 20 - Object.keys(counts[g] ?? {}).length;
  if (name === 'freehit') return range.find((g) => blanks(g) >= 4) ?? range.find(isDouble) ?? range[range.length - 1]!;
  if (name === 'wildcard') {
    // قبل أول دبل بجولة، ولو مفيش: في نص المدى
    const d = range.find((g) => isDouble(g) && range.includes(g - 1));
    return d ? d - 1 : range[Math.floor(range.length / 2)]!;
  }
  return range.find(isDouble) ?? range[range.length - 1]!;
}

/** رقم عشوائي ثابت من seed (عشان التجربة تتعاد بنفس النتيجة) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function playSeason(ds: ModelDataset & { priceByGw?: Record<number, Record<number, number>> }, o: SimOptions = {}): SeasonSimResult {
  if (o.historicalOnly && !ds.priceByGw) throw new Error('المحاكاة التاريخية محتاجة أسعار الجولات');
  const from = o.from ?? 6;
  const to = o.to ?? 38;
  const params = o.params ?? PARAMS;
  const transfers = o.transfers ?? 'assistant';
  const chipPolicy = o.chips ?? 'none';
  const risk = o.risk ?? 'balanced';
  const counts = fixtureCounts(ds.fixtures);
  const typeOf = new Map(ds.players.map((p) => [p.id, p.type]));
  const posOf = (id: number): Position => POSITION_BY_TYPE[typeOf.get(id) ?? 3] ?? 'MID';
  const playerTeam = new Map(ds.players.map((p) => [p.id, p.team]));
  const penOrder = !o.historicalOnly && (ds as any).setPieces ? Object.fromEntries(Object.entries((ds as any).setPieces as Record<string, { pen: number | null }>).map(([id, v]) => [id, v.pen])) : undefined;
  const base: PlayerSlim[] = ds.players.map((p) => ({
    id: p.id, web_name: p.name, team: p.team, element_type: p.type, now_cost: 50, cost_change_start: 0, cost_change_event: 0,
    status: 'a', chance_of_playing_next_round: null, chance_of_playing_this_round: null, news: '', news_added: null,
    selected_by_percent: '0', form: '0', ep_next: null, event_points: 0, total_points: 0,
  }));
  const priceAt = (id: number, g: number) => {
    for (let k = g; k >= 1; k--) {
      const v = ds.priceByGw?.[k]?.[id];
      if (v) return v;
    }
    if (o.historicalOnly) return 0;
    for (let k = g + 1; k <= 38; k++) {
      const v = ds.priceByGw?.[k]?.[id];
      if (v) return v;
    }
    return 45;
  };
  const st = emptyFeatures(params.hl);
  let holding: Holding[] = [];
  let bank = 0;
  let ft = 1;
  const windows = (o.chipWindows ?? DEFAULT_CHIPS).filter((c) => !o.separable || c.name !== 'wildcard').map((c) => ({ ...c }));
  const usedChips = new Set<number>(); // index في windows
  const naivePlan = new Map<number, number>(); // index ← الجولة
  const res: SeasonSimResult = { total: 0, gws: [], hits: 0, transfers: 0, chips: [], chipGain: 0 };
  const teamCount = (fx: number, team: number) => counts[fx]?.[team] ?? 0;

  for (let t = 1; t <= to; t++) {
    if (t >= from) {
      const gwsH: number[] = [];
      for (let g = t; g <= Math.min(38, t + 5); g++) gwsH.push(g);
      const strength = fitTeamStrength(ds.teams, ds.teamIds, { forGw: t, prior: o.historicalOnly ? undefined : ds.prior, ...params.fit });
      const slim = ds.teamByGw ? base.map((p) => ({ ...p, team: teamAt(ds, p.id, t, p.team) })) : base;
      const proj = project({
        players: slim, features: st, strength, fixtures: ds.fixtures, gws: gwsH.map((id) => ({ id, deadline: '2000-01-01T00:00:00Z' })),
        ignoreAvailability: true, params, penOrder, market: o.historicalOnly ? undefined : ds.market,
      });
      const rawPlayers: PlanPlayer[] = proj.map((x) => ({
        id: x.id, name: String(x.id), team: x.team, pos: x.pos, price: priceAt(x.id, t), xp: x.xp, pStart: x.rates.pStart, owned: 0,
      }));
      const initial = o.historicalOnly ? rawPlayers.filter(p => p.price > 0) : rawPlayers;
      const players = o.experiment?.minutes ? reviseMinutes(initial, ds.gws, t) : initial;
      o.observeForecast?.(t, players);
      const pm = new Map(players.map((p) => [p.id, p]));
      const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
      const pPos = (id: number) => pm.get(id)?.pos ?? posOf(id);
      const sellOf = (h: Holding) => sellingPrice(h.buy, priceAt(h.id, t));

      // فريق البداية: أحسن 15 على الأفق بـ 100 مليون
      if (!holding.length) {
        const rnd = o.startSeed ? mulberry32(o.startSeed) : null;
        const sd = o.startNoise ?? 0.4;
        const noisy = rnd
          ? initial.map((p) => {
              const z = Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
              const k = Math.exp(sd * z);
              return { ...p, xp: p.xp.map((v) => v * k) };
            })
          : initial;
        const sq = bestSquad(noisy, { budget: 1000, weights: [1, 0.9, 0.8, 0.7, 0.6, 0.5].slice(0, gwsH.length) }, o.solver);
        if (o.historicalOnly && sq.squad.length !== 15) throw new Error('بيانات البداية مش كفاية لفريق كامل');
        holding = sq.squad.map((id) => ({ id, buy: pm.get(id)!.price }));
        bank = 1000 - holding.reduce((a, h) => a + h.buy, 0);
        ft = 1;
      }

      // الشيبس: أنهي شيبة الجولة دي
      let chip: ChipName | null = null;
      let chipSoon = false;
      let wildcardGw: number | undefined;
      let chipSquad: number[] | null = null;
      const open = windows.map((w, k) => ({ w, k })).filter(({ w, k }) => !usedChips.has(k) && w.stopEvent >= t && w.startEvent <= 38);
      const avail = open.filter(({ w }) => w.startEvent <= t);
      const squadInput = () => ({
        players, squad: holding.map((h) => ({ id: h.id, sell: sellOf(h) })), bank, ft, gws: gwsH, risk,
        beam: o.beam ?? 4, candidates: o.candidates ?? 30, ...o.plan,
      });
      if (chipPolicy === 'planner' && avail.length) {
        // نخطط للشيبس المتاحة دلوقتي بس (نسخة النص التاني بتدخل من الجولة 20)
        const chips = avail.map(({ w }) => ({ ...w, startEvent: Math.max(w.startEvent, t) }));
        const si = { plan: squadInput(), chips, fixtureCount: counts, solver: o.solver, wcScale: o.wcScale, bbAfterWc: o.bbAfterWc };
        const vals = chipValues(si);
        const pl = seasonChipPlan(si, vals);
        wildcardGw = pl.items.find(it => it.chip === 'wildcard' && !it.open && !it.wait)?.gw;
        const now = pl.items.find((it) => it.gw === t);
        const soon = o.noHitsBeforeChip ?? 0;
        if (soon) chipSoon = pl.items.some((it) => (it.chip === 'wildcard' || it.chip === 'freehit') && it.gw > t && it.gw <= t + soon && !it.open && !it.wait);
        if (now) {
          chip = now.chip;
          if (now.squad) chipSquad = now.squad;
          usedChips.add(avail.find(({ w }) => w.name === now.chip)!.k);
        }
      } else if (chipPolicy === 'naive' && avail.length) {
        const taken = new Set<number>([...naivePlan.values()]);
        for (const { w, k } of avail) {
          if (!naivePlan.has(k)) {
            const g = naiveChipGw(w.name, { ...w, startEvent: Math.max(w.startEvent, t) }, counts, taken, t);
            naivePlan.set(k, g);
            taken.add(g);
          }
        }
        const wc = avail.find(({w}) => w.name === 'wildcard');
        if (wc) wildcardGw = naivePlan.get(wc.k);
        const k = avail.find(({ k }) => naivePlan.get(k) === t)?.k;
        if (k !== undefined) {
          chip = windows[k]!.name;
          usedChips.add(k);
        }
      }

      if (o.forceChip?.gw === t) {
        chip = o.forceChip.chip;
        if (chip === 'wildcard') {
          // التقدير اللي الخطة كانت هتشوفه (من غير الضرب في WC_SCALE)، عشان نقارنه بالمكسب الحقيقي
          const v = chipValues({ plan: squadInput(), chips: [{ name: 'wildcard', startEvent: t, stopEvent: t }], fixtureCount: counts, solver: o.solver, wcScale: 1 });
          res.wcEstimate = v.wildcard[0]?.gain ?? 0;
          res.wcSignals = wcSignals(squadInput(), counts);
          chipSquad = v.wildcard[0]?.squad ?? null;
        }
      }
      // في "نفس المسار" الشيبة مبتأثرش على التبديلات ولا التشكيلة، ومكسبها بيتحسب تحت لوحده
      const played_chip = chip;
      if (o.separable) chip = null;
      // التبديلات
      let moves = 0;
      let hits = 0;
      const before = holding.map((h) => h.id);
      let squadThisGw = before;
      if (chip === 'wildcard' || chip === 'freehit') {
        const budget = bank + holding.reduce((a, h) => a + sellOf(h), 0);
        const sq =
          chipSquad ??
          bestSquad(
            players,
            chip === 'freehit'
              ? { budget, weights: gwsH.map((_, j) => (j === 0 ? 1 : 0)) }
              : { budget, weights: [1, 0.95, 0.9, 0.85, 0.8, 0.75].slice(0, gwsH.length), costOf: (p) => { const h = holding.find((x) => x.id === p.id); return h ? sellOf(h) : p.price; } },
            o.solver,
          ).squad;
        squadThisGw = sq;
        if (chip === 'wildcard') {
          const keep = new Map(holding.map((h) => [h.id, h]));
          const next = sq.map((id) => keep.get(id) ?? { id, buy: pm.get(id)!.price });
          bank = budget - next.reduce((a, h) => a + (keep.has(h.id) ? sellOf(h) : h.buy), 0);
          holding = next;
          moves = sq.filter((id) => !keep.has(id)).length;
        }
        // التبديلات المجانية بتتشال زي ما هي (قواعد 2024/25+)
      } else if (transfers === 'assistant') {
        const pin: PlanInput = chipSoon ? { ...squadInput(), recommendBold: false } : squadInput();
        const reset = wildcardGw;
        if (o.experiment?.decision && reset && reset > t && reset <= t + 5) {
          // المكسب بعد إعادة بناء الفريق مش مضمون، نقيّم التبديل لحد الوايلد كارد بس.
          pin.weights = gwsH.map((gw, k) => gw < reset ? 1 - 0.1 * k : 0);
          if (reset <= t + 2) pin.recommendBold = false;
        }
        const plan = o.milp && o.solver ? planNextMilp(pin, o.solver, 40, 8) : planNext(pin, o.cautious || o.experiment?.decision);
        const opt = o.experiment?.decision ? chooseV2(pin, plan).option : o.cautious ? cautiousChoice(plan) : plan.options.find((x) => x.kind === plan.recommended)!;
        o.observe?.(pin,plan,opt,proj);
        for (const m of opt.moves) {
          const h = holding.find((x) => x.id === m.out)!;
          bank += sellOf(h) - pm.get(m.in)!.price;
          holding = holding.map((x) => (x.id === m.out ? { id: m.in, buy: pm.get(m.in)!.price } : x));
        }
        moves = opt.moves.length;
        hits = opt.hits;
        ft = opt.ftAfter;
        squadThisGw = holding.map((h) => h.id);
      } else {
        ft = Math.min(5, ft + 1);
      }

      // التشكيلة والنقط الحقيقية
      const lineup = (ids: number[]) => {
        const lu = bestLineup(ids, 0, xpOf, pPos);
        if (o.experiment?.captain) Object.assign(lu, leaders(lu.xi, pm));
        return lu;
      };
      const lu = lineup(squadThisGw);
      const rows = new Map((ds.gws[t] ?? []).map((r) => [r.id, r]));
      const played = (id: number) => (rows.get(id)?.min ?? 0) > 0;
      const ptsOf = (id: number) => rows.get(id)?.pts ?? 0;
      const xi = chip === 'bboost' ? [...lu.xi, ...lu.bench] : autoSubs(lu.xi, lu.bench, played, pPos);
      const cap = played(lu.captain) ? lu.captain : played(lu.vice) ? lu.vice : null;
      let pts = xi.reduce((a, id) => a + ptsOf(id), 0);
      if (cap !== null) pts += ptsOf(cap) * (chip === '3xc' ? 2 : 1);
      pts -= 4 * hits;
      if (o.observeScore) {
        const old = lineup(before);
        const oldXi = chip === 'bboost' ? [...old.xi, ...old.bench] : autoSubs(old.xi, old.bench, played, pPos);
        const oldBonus = played(old.captain) ? ptsOf(old.captain) : played(old.vice) ? ptsOf(old.vice) : 0;
        const hold = oldXi.reduce((sum, id) => sum + ptsOf(id), oldBonus * (chip === '3xc' ? 2 : 1));
        o.observeScore(t, chip === 'wildcard' || chip === 'freehit' ? 0 : pts - hold, cap === null ? 0 : ptsOf(cap));
      }
      res.total += pts;
      res.hits += hits;
      res.transfers += moves;
      res.gws.push({ gw: t, points: pts, hits, moves, chip, captain: lu.captain });
      if (chip) res.chips.push({ chip, gw: t, points: pts });
      if (o.separable && played_chip) {
        let gain = 0;
        if (played_chip === '3xc') gain = cap !== null ? ptsOf(cap) : 0;
        else if (played_chip === 'bboost') gain = [...lu.xi, ...lu.bench].reduce((a, id) => a + ptsOf(id), 0) - xi.reduce((a, id) => a + ptsOf(id), 0);
        else if (played_chip === 'freehit') {
          const budget = bank + holding.reduce((a, h) => a + sellOf(h), 0);
          const fh = chipSquad ?? bestSquad(players, { budget, weights: gwsH.map((_, j) => (j === 0 ? 1 : 0)) }, o.solver).squad;
          const fl = bestLineup(fh, 0, xpOf, pPos);
          const fxi = autoSubs(fl.xi, fl.bench, played, pPos);
          const fc = played(fl.captain) ? fl.captain : played(fl.vice) ? fl.vice : null;
          gain = fxi.reduce((a, id) => a + ptsOf(id), 0) + (fc !== null ? ptsOf(fc) : 0) - (pts + 4 * hits);
        }
        res.chipGain += gain;
        res.chips.push({ chip: played_chip, gw: t, points: pts, gain });
      }
      void teamCount;
    }
    addGameweek(st, t, ds.gws[t] ?? [], new Map(Object.entries(counts[t] ?? {}).map(([k, v]) => [Number(k), v])), playerTeam);
  }
  return res;
}
