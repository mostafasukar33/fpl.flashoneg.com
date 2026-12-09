/**
 * تقييم الفريق (ب): هل التقييم بيعني حاجة؟
 *   npm run rating-check                 ← المحاكي (3 مواسم) + فرق حقيقية من الموسم ده
 *   npm run rating-check -- --sim-only   ← المحاكي بس
 *   npm run rating-check -- --real-only  ← الفرق الحقيقية بس
 *   --teams=30 (فرق لكل لقطة في المحاكي)، --jobs=N (المعالجات)، --out=ملف.jsonl
 *
 * المحاكي: في كل موسم من التلاتة، في الجولات 6، 9، ... 30، بنبني فرق كتير مختلفة (بداية عشوائية زي D44، بانحراف
 * وفلوس مختلفة، وفرق بالملكية زي الـ backtest)، ولكل فريق: التقييم بكل طريقة (من التوقعات اللي كانت معروفة وقتها بس)،
 * والمقاييس البسيطة، والنقط الحقيقية في الـ 6 جولات اللي بعدها لو الفريق فضل زي ما هو (أحسن 11 بالتوقع، والتبديل
 * الأوتوماتيكي، والنايب).
 *
 * الموسم الحالي: تشكيلات حقيقية من دوريات الفريق 3502303 في الجولات 6–9 (من الـ proxy بتاعنا، وبكاش في .cache)،
 * والتقييم وقتها من التوقعات اللي كانت معروفة بس، قدام نقطهم الحقيقية في الـ 6 جولات اللي بعدها (من FPL، بعد الـ -4)
 * ونقط نفس الفريق لو فضل زي ما هو.
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  autoSubs, bestLineup, bestSquad, emptyFeatures, addGameweek, fitTeamStrength, fixtureCounts, mulberry32, PARAMS, POSITION_BY_TYPE, project,
  randomSquads, rateTeam, squadPoints, teamAt, typicalSquad, RATING_WEIGHTS, HORIZON_WEIGHTS,
  type LpSolver, type ModelDataset, type PlanPlayer, type PlayerSlim, type Position, type RatingMethod,
} from '../packages/core/src/index';
import { HOLDOUT_SEASON, TRAIN_SEASONS, CURRENT_SEASON, attachMarket, loadCurrent, loadSeason } from './history-data';

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const flag = (k: string) => process.argv.includes(`--${k}`);
const SEASONS = arg('season')?.split(',') ?? [...TRAIN_SEASONS, HOLDOUT_SEASON];
const SNAP = arg('gws')?.split(',').map(Number) ?? [6, 9, 12, 15, 18, 21, 24, 27, 30];
const TEAMS = Number(arg('teams') ?? 30);
const jobs = Number(arg('jobs') ?? availableParallelism());
const child = process.env.RC_CHILD;
const METHODS: RatingMethod[] = ['ratio', 'diff', 'ratioSteep'];
const H = 6;

export interface Row {
  src: 'sim' | 'real';
  s: string;
  gw: number;
  team: string;
  /** التقييم بكل طريقة */
  ratio: number;
  diff: number;
  ratioSteep: number;
  /** المقاييس البسيطة */
  value: number;
  past: number;
  xp: number;
  budget: number;
  /** النقط الحقيقية في الـ 6 جولات: الفريق زي ما هو، ونقط أحسن 15 بنفس الفلوس زي ما هو */
  real: number;
  realBest: number;
  /** الموسم الحالي: النقط الحقيقية من FPL (بتبديلاتهم وشيبسهم، بعد الـ -4) */
  fpl?: number;
}

// ───────────── اللقطة: التوقعات اللي كانت معروفة في الجولة t ─────────────
type Snap = { players: PlanPlayer[]; gws: number[]; past: Map<number, number>; ds: ModelDataset };

function snapshot(ds: ModelDataset & { priceByGw?: Record<number, Record<number, number>>; ownByGw?: Record<number, Record<number, number>> }, t: number, prices?: Record<number, Record<number, number>>, own?: Record<number, Record<number, number>>): Snap {
  const priceByGw = prices ?? ds.priceByGw ?? {};
  const ownByGw = own ?? ds.ownByGw ?? {};
  const gws: number[] = [];
  for (let g = t; g <= Math.min(38, t + H - 1); g++) gws.push(g);
  // نفس المواصفات بتاعة المحاكي (playSeason): الجولات اللي قبل t بس
  const st = emptyFeatures(PARAMS.hl);
  const counts = fixtureCounts(ds.fixtures);
  const playerTeam = new Map(ds.players.map((p) => [p.id, p.team]));
  for (let g = 1; g < t; g++) addGameweek(st, g, ds.gws[g] ?? [], new Map(Object.entries(counts[g] ?? {}).map(([k, v]) => [Number(k), v])), playerTeam);
  const strength = fitTeamStrength(ds.teams, ds.teamIds, { forGw: t, prior: ds.prior, ...PARAMS.fit });
  const base: PlayerSlim[] = ds.players.map((p) => ({
    id: p.id, web_name: p.name, team: teamAt(ds, p.id, t, p.team), element_type: p.type, now_cost: 50, cost_change_start: 0, cost_change_event: 0,
    status: 'a', chance_of_playing_next_round: null, chance_of_playing_this_round: null, news: '', news_added: null,
    selected_by_percent: '0', form: '0', ep_next: null, event_points: 0, total_points: 0,
  }));
  const penOrder = (ds as any).setPieces ? Object.fromEntries(Object.entries((ds as any).setPieces as Record<string, { pen: number | null }>).map(([id, v]) => [id, v.pen])) : undefined;
  const proj = project({ players: base, features: st, strength, fixtures: ds.fixtures, gws: gws.map((id) => ({ id, deadline: '2000-01-01T00:00:00Z' })), ignoreAvailability: true, params: PARAMS, penOrder, market: ds.market });
  const priceAt = (id: number) => {
    for (let k = t; k >= 1; k--) if (priceByGw[k]?.[id]) return priceByGw[k]![id]!;
    for (let k = t + 1; k <= 38; k++) if (priceByGw[k]?.[id]) return priceByGw[k]![id]!;
    return 45;
  };
  const ownAt = (id: number) => ownByGw[t]?.[id] ?? ownByGw[t - 1]?.[id] ?? 0;
  const players: PlanPlayer[] = proj.map((x) => ({ id: x.id, name: String(x.id), team: x.team, pos: x.pos, price: priceAt(x.id), xp: x.xp, pStart: x.rates.pStart, owned: ownAt(x.id) }));
  const past = new Map<number, number>();
  for (let g = 1; g < t; g++) for (const r of ds.gws[g] ?? []) past.set(r.id, (past.get(r.id) ?? 0) + r.pts);
  return { players, gws, past, ds };
}

/** النقط الحقيقية لفريق ثابت على الـ 6 جولات: أحسن 11 بالتوقع (اللي كان معروف وقتها)، والتبديل الأوتوماتيكي، والنايب */
function realPoints(sn: Snap, squad: number[]): number {
  const pm = new Map(sn.players.map((p) => [p.id, p]));
  const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number): Position => pm.get(id)?.pos ?? 'MID';
  let tot = 0;
  sn.gws.forEach((gw, g) => {
    const lu = bestLineup(squad, g, xpOf, posOf);
    const pts = new Map<number, number>();
    const min = new Map<number, number>();
    for (const r of sn.ds.gws[gw] ?? []) {
      pts.set(r.id, (pts.get(r.id) ?? 0) + r.pts);
      min.set(r.id, (min.get(r.id) ?? 0) + r.min);
    }
    const played = (id: number) => (min.get(id) ?? 0) > 0;
    const xi = autoSubs(lu.xi, lu.bench, played, posOf);
    const cap = played(lu.captain) ? lu.captain : played(lu.vice) ? lu.vice : null;
    tot += xi.reduce((a, id) => a + (pts.get(id) ?? 0), 0) + (cap !== null ? pts.get(cap) ?? 0 : 0);
  });
  return tot;
}

function rowFor(sn: Snap, squad: { id: number; sell: number }[], bank: number, solver: LpSolver, meta: Pick<Row, 'src' | 's' | 'gw' | 'team'> & { fpl?: number }): Row {
  const pm = new Map(sn.players.map((p) => [p.id, p]));
  const ids = squad.map((s) => s.id);
  const xpOf = (id: number, g: number) => pm.get(id)?.xp[g] ?? 0;
  const posOf = (id: number): Position => pm.get(id)?.pos ?? 'MID';
  const r: Partial<Row> = { ...meta };
  let bestSq: number[] = [];
  for (const m of METHODS) {
    const rt = rateTeam({ players: sn.players, squad, bank, gws: sn.gws, solver, method: m, light: true });
    (r as any)[m] = rt.score;
    if (m === 'ratio') bestSq = rt.bestSquad;
  }
  r.value = ids.reduce((a, id) => a + (pm.get(id)?.price ?? 0), 0);
  r.past = ids.reduce((a, id) => a + (sn.past.get(id) ?? 0), 0);
  r.xp = squadPoints(ids, HORIZON_WEIGHTS.slice(0, sn.gws.length), xpOf, posOf);
  r.budget = bank + squad.reduce((a, s) => a + s.sell, 0);
  r.real = realPoints(sn, ids);
  r.realBest = realPoints(sn, bestSq);
  return r as Row;
}

/** فرق اللقطة في المحاكي: بداية عشوائية (D44) بانحراف وفلوس مختلفة، وفرق بالملكية (زي الـ backtest)، والفريق النمطي */
function simTeams(sn: Snap, seed: number, solver: LpSolver): { squad: number[]; bank: number; kind: string }[] {
  const rnd = mulberry32(seed);
  const out: { squad: number[]; bank: number; kind: string }[] = [];
  const pm = new Map(sn.players.map((p) => [p.id, p]));
  const cost = (sq: number[]) => sq.reduce((a, id) => a + pm.get(id)!.price, 0);
  const nNoisy = Math.ceil(TEAMS * 0.6);
  for (let k = 0; k < nNoisy; k++) {
    const sd = 0.2 + rnd() * 1.3;
    const budget = Math.round(960 + rnd() * 80);
    const noisy = sn.players.map((p) => {
      const z = Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
      return { ...p, xp: p.xp.map((v) => v * Math.exp(sd * z)) };
    });
    const sq = bestSquad(noisy, { budget, weights: HORIZON_WEIGHTS.slice(0, sn.gws.length) }, solver).squad;
    out.push({ squad: sq, bank: budget - cost(sq), kind: `noisy${sd.toFixed(1)}` });
  }
  // فرق بالملكية (الاختيار عشوائي ووزنه الملكية): في حدود 105 مليون
  const pool = sn.players.filter((p) => (sn.past.get(p.id) ?? 0) > 0 || p.owned > 0);
  const meta = pool.map((p) => ({ team: p.team, type: ({ GKP: 1, DEF: 2, MID: 3, FWD: 4 } as const)[p.pos], own: p.owned / 1000 }));
  for (const idx of randomSquads(meta, TEAMS * 3, seed + 7)) {
    if (out.length >= TEAMS - 1) break;
    if (idx.length !== 15) continue;
    const sq = idx.map((i) => pool[i]!.id);
    const c = cost(sq);
    if (c > 1050) continue;
    out.push({ squad: sq, bank: Math.max(0, Math.round(rnd() * 30)), kind: 'owned' });
  }
  const typ = typicalSquad(sn.players, 1000);
  if (typ.length === 15) out.push({ squad: typ, bank: 1000 - cost(typ), kind: 'typical' });
  return out;
}

// ───────────── الموسم الحالي: تشكيلات حقيقية من الدوريات ─────────────
const BASE = process.env.FPL_BASE ?? 'https://fpl.flashoneg.com';
const RCACHE = new URL('../.cache/rating-real/', import.meta.url);
async function getJson<T>(path: string): Promise<T> {
  mkdirSync(RCACHE, { recursive: true });
  const local = new URL(path.replace(/[^a-z0-9]+/gi, '_') + '.json', RCACHE);
  if (existsSync(local)) return JSON.parse(readFileSync(local, 'utf8'));
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`${BASE}/api/fpl/${path}`);
    if (r.ok) {
      const j = await r.json();
      writeFileSync(local, JSON.stringify(j));
      await new Promise((res) => setTimeout(res, 300)); // طلبات قليلة وهادية
      return j as T;
    }
    await new Promise((res) => setTimeout(res, 1000 * 2 ** i));
  }
  throw new Error(`فشل ${path}`);
}

async function realEntries(me: number, max: number): Promise<number[]> {
  const e = await getJson<any>(`entry/${me}/`);
  // الدوريات الخاصة الأول (مش العامة الكبيرة)
  const leagues = (e.leagues.classic as any[]).filter((l) => l.league_type === 'x').sort((a, b) => a.rank_count - b.rank_count);
  const ids = new Set<number>([me]);
  for (const l of leagues) {
    const st = await getJson<any>(`leagues-classic/${l.id}/standings/`);
    for (const r of st.standings.results as any[]) {
      ids.add(r.entry);
      if (ids.size >= max) return [...ids];
    }
  }
  return [...ids];
}

async function realRows(solver: LpSolver): Promise<Row[]> {
  const ds = loadCurrent() as ModelDataset;
  const cur = await loadSeason(CURRENT_SEASON); // الأسعار والملكية في كل جولة (vaastav، لحد الجولة 10)
  const lastGw = Math.max(...Object.keys(ds.gws).map(Number));
  const entries = await realEntries(3502303, Number(arg('entries') ?? 30));
  const out: Row[] = [];
  const RG = [6, 7, 8, 9].filter((g) => g + H - 1 <= lastGw);
  const snaps = new Map(RG.map((t) => [t, snapshot(ds, t, cur.priceByGw, cur.ownByGw)]));
  for (const id of entries) {
    const hist = await getJson<any>(`entry/${id}/history/`);
    const byGw = new Map((hist.current as any[]).map((h) => [h.event, h]));
    for (const t of RG) {
      const picks = await getJson<any>(`entry/${id}/event/${t}/picks/`).catch(() => null);
      if (!picks || picks.active_chip === 'freehit' || picks.picks?.length !== 15) continue;
      const sn = snaps.get(t)!;
      const pm = new Map(sn.players.map((p) => [p.id, p]));
      if (!picks.picks.every((p: any) => pm.has(p.element))) continue;
      // فلوس البيع مش معروفة من التشكيلة العامة: بنستخدم السعر وقتها (تقريب صغير، أقل من 0.1 للاعب في المتوسط)
      const squad = picks.picks.map((p: any) => ({ id: p.element, sell: pm.get(p.element)!.price }));
      const bank = picks.entry_history?.bank ?? 0;
      let fpl = 0;
      for (let g = t; g < t + H; g++) {
        const h = byGw.get(g);
        fpl += (h?.points ?? 0) - (h?.event_transfers_cost ?? 0);
      }
      out.push(rowFor(sn, squad, bank, solver, { src: 'real', s: CURRENT_SEASON, gw: t, team: String(id), fpl }));
    }
  }
  return out;
}

// ───────────── الإحصاء ─────────────
const ranks = (a: number[]) => {
  const o = a.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]);
  const r = new Array<number>(a.length);
  for (let i = 0; i < o.length; ) {
    let j = i;
    while (j + 1 < o.length && o[j + 1]![0] === o[i]![0]) j++;
    for (let k = i; k <= j; k++) r[o[k]![1]] = (i + j) / 2;
    i = j + 1;
  }
  return r;
};
const pearson = (a: number[], b: number[]) => {
  const n = a.length;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i]! - ma) * (b[i]! - mb);
    da += (a[i]! - ma) ** 2;
    db += (b[i]! - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
};
const spearman = (a: number[], b: number[]) => pearson(ranks(a), ranks(b));
const meanSe = (x: number[]) => {
  const m = x.reduce((a, b) => a + b, 0) / Math.max(1, x.length);
  const se = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, x.length - 1) / Math.max(1, x.length));
  return { m, se };
};
const f2 = (x: number) => x.toFixed(2);

const MEASURES: { key: keyof Row; label: string }[] = [
  { key: 'ratio', label: 'التقييم: نسبة من الأحسن (ratio)' },
  { key: 'diff', label: 'التقييم: الفرق بالنقط (diff)' },
  { key: 'ratioSteep', label: 'التقييم: نسبة، والبعيد وزنه أقل (ratioSteep)' },
  { key: 'xp', label: 'بسيط: مجموع المتوقع (من غير مقارنة)' },
  { key: 'value', label: 'بسيط: قيمة الفريق بالفلوس' },
  { key: 'past', label: 'بسيط: نقط اللعيبة اللي فاتت' },
];

/** لكل لقطة (موسم × جولة): الارتباط جواها، وبعدين المتوسط ± الخطأ على اللقطات */
function table(rows: Row[], target: (r: Row) => number, title: string) {
  const groups = new Map<string, Row[]>();
  for (const r of rows) (groups.get(`${r.s}|${r.gw}`) ?? groups.set(`${r.s}|${r.gw}`, []).get(`${r.s}|${r.gw}`)!).push(r);
  const gs = [...groups.values()].filter((g) => g.length >= 5);
  console.log(`\n### ${title}`);
  console.log(`> ${rows.length} فريق في ${gs.length} لقطة (موسم × جولة). الارتباط جوه كل لقطة، والمتوسط ± الخطأ على اللقطات. "أعلى تلت − أقل تلت": فرق النقط الحقيقية على الـ 6 جولات بين أعلى تلت وأقل تلت في نفس اللقطة.`);
  console.log('| المقياس | Spearman | Pearson | أعلى تلت − أقل تلت (نقط) | Spearman المجمّع |\n|---|---|---|---|---|');
  for (const m of MEASURES) {
    const sp = gs.map((g) => spearman(g.map((r) => r[m.key] as number), g.map(target)));
    const pe = gs.map((g) => pearson(g.map((r) => r[m.key] as number), g.map(target)));
    const tb = gs.map((g) => {
      const s = [...g].sort((a, b) => (b[m.key] as number) - (a[m.key] as number));
      const k = Math.max(1, Math.floor(s.length / 3));
      const avg = (x: Row[]) => x.reduce((a, r) => a + target(r), 0) / x.length;
      return avg(s.slice(0, k)) - avg(s.slice(-k));
    });
    const a = meanSe(sp), b = meanSe(pe), c = meanSe(tb);
    const pooled = spearman(rows.map((r) => r[m.key] as number), rows.map(target));
    console.log(`| ${m.label} | ${f2(a.m)} ± ${f2(a.se)} | ${f2(b.m)} ± ${f2(b.se)} | ${c.m.toFixed(1)} ± ${c.se.toFixed(1)} | ${f2(pooled)} |`);
  }
  // الفرق الزوجي: التقييم (ratio) قدام أحسن مقياس بسيط، لقطة لقطة
  for (const [a, b] of [['ratio', 'xp'], ['ratio', 'value'], ['ratio', 'past'], ['ratioSteep', 'ratio'], ['diff', 'ratio']] as [keyof Row, keyof Row][]) {
    const d = gs.map((g) => spearman(g.map((r) => r[a] as number), g.map(target)) - spearman(g.map((r) => r[b] as number), g.map(target)));
    const s = meanSe(d);
    console.log(`- ${String(a)} − ${String(b)} (Spearman، زوجي): ${s.m >= 0 ? '+' : ''}${f2(s.m)} ± ${f2(s.se)}، أحسن في ${d.filter((x) => x > 0).length} من ${d.length} لقطة`);
  }
}

function report(rows: Row[]) {
  const sim = rows.filter((r) => r.src === 'sim');
  const real = rows.filter((r) => r.src === 'real');
  if (sim.length) {
    const seasons = [...new Set(sim.map((r) => r.s))];
    console.log(`\n## المحاكي: ${seasons.length} مواسم (${seasons.join('، ')})، الجولات ${[...new Set(sim.map((r) => r.gw))].sort((a, b) => a - b).join('، ')}، و${(sim.length / Math.max(1, seasons.length * new Set(sim.map((r) => r.gw)).size)).toFixed(0)} فريق في كل لقطة`);
    table(sim, (r) => r.real, 'النقط الحقيقية في الـ 6 جولات (الفريق زي ما هو)');
    table(sim, (r) => r.real - r.realBest, 'النقط الحقيقية قدام أحسن 15 بنفس الفلوس (الفريق − الأحسن، الاتنين زي ما هم)');
    for (const s of seasons) table(sim.filter((r) => r.s === s), (r) => r.real, `موسم ${s} لوحده: النقط الحقيقية`);
  }
  if (real.length) {
    console.log(`\n## الموسم الحالي: ${new Set(real.map((r) => r.team)).size} فريق حقيقي من الدوريات، الجولات ${[...new Set(real.map((r) => r.gw))].join('، ')}`);
    table(real, (r) => r.fpl ?? 0, 'نقطهم الحقيقية من FPL في الـ 6 جولات (بتبديلاتهم وشيبسهم، بعد الـ -4)');
    table(real, (r) => r.real, 'نقط نفس التشكيلة لو فضلت زي ما هي');
  }
}

// ───────────── التشغيل ─────────────
type Task = { s: string; gw: number };
const tasks: Task[] = flag('real-only') ? [] : SEASONS.flatMap((s) => SNAP.map((gw) => ({ s, gw })));

if (child) {
  const [k, n] = child.split('/').map(Number) as [number, number];
  const highs = (await import('highs')).default as unknown as () => Promise<LpSolver>;
  const solver = await highs();
  const cache = new Map<string, Awaited<ReturnType<typeof loadSeason>>>();
  for (let i = k; i < tasks.length; i += n) {
    const { s, gw } = tasks[i]!;
    if (!cache.has(s)) {
      const ds = await loadSeason(s);
      await attachMarket(ds, s);
      cache.set(s, ds);
    }
    const sn = snapshot(cache.get(s)!, gw);
    const teams = simTeams(sn, 7000 + gw * 31 + s.charCodeAt(3), solver);
    const pm = new Map(sn.players.map((p) => [p.id, p]));
    teams.forEach((tm, j) => {
      const row = rowFor(sn, tm.squad.map((id) => ({ id, sell: pm.get(id)!.price })), tm.bank, solver, { src: 'sim', s, gw, team: `${tm.kind}#${j}` });
      console.log('@@' + JSON.stringify(row));
    });
  }
  process.exit(0);
}

const t0 = Date.now();
const rows: Row[] = [];
if (tasks.length) {
  // البيانات تتنزل مرة واحدة قبل التقسيم (عشان الشغلانات متقراش ملف لسه بيتكتب)
  for (const s of SEASONS) await attachMarket(await loadSeason(s), s);
  await Promise.all(
    Array.from({ length: Math.min(jobs, tasks.length) }, (_, k) =>
      new Promise<void>((res, rej) => {
        const p = spawn('npx', ['vite-node', 'scripts/rating-check.ts', '--', ...process.argv.slice(2).filter((a) => a !== '--')], {
          env: { ...process.env, RC_CHILD: `${k}/${Math.min(jobs, tasks.length)}` },
          stdio: ['ignore', 'pipe', 'inherit'],
        });
        let buf = '';
        p.stdout.on('data', (d) => {
          buf += d;
          const lines = buf.split('\n');
          buf = lines.pop()!;
          for (const l of lines) if (l.startsWith('@@')) rows.push(JSON.parse(l.slice(2)));
        });
        p.on('exit', (c) => (c === 0 ? res() : rej(new Error(`شغلانة ${k} وقفت (${c})`))));
      }),
    ),
  );
}
if (!flag('sim-only')) {
  const highs = (await import('highs')).default as unknown as () => Promise<LpSolver>;
  rows.push(...(await realRows(await highs())));
}
console.error(`> ${rows.length} فريق في ${((Date.now() - t0) / 1000).toFixed(0)} ثانية`);
const out = arg('out');
if (out) writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
report(rows);
void RATING_WEIGHTS;
