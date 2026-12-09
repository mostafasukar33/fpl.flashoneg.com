/**
 * تحميل بيانات المواسم اللي فاتت (مجانية، رخصة MIT) من ريبو vaastav/Fantasy-Premier-League على GitHub،
 * وتخزينها في .cache/history (مش في git). أي جلسة جاية بتنزّلها لوحدها بأمر واحد.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildSeason, marketByFixture, parseOddsCsv, type HistorySeason, type ModelDataset } from '../packages/core/src/index';

export const HISTORY_SOURCE = 'https://raw.githubusercontent.com/vaastav/Fantasy-Premier-League/master/data';
/**
 * المواسم اللي فيها xG و"بدأ الماتش" من أول جولة. 2021/22 مفيهوش xG خالص، و2022/23 الـ xG والـ starts فيه بيبدأوا من الجولة 16 بس،
 * فالاتنين برا التدريب.
 */
export const TRAIN_SEASONS = ['2023-24', '2024-25'];
export const HOLDOUT_SEASON = '2025-26';
export const CURRENT_SEASON = '2026-27';
const FILES = { mergedGw: 'gws/merged_gw.csv', fixtures: 'fixtures.csv', playersRaw: 'players_raw.csv', teams: 'teams.csv' } as const;
const CACHE = new URL('../.cache/history/', import.meta.url);

async function fetchText(url: string): Promise<string> {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.text();
      if (r.status === 404) throw new Error(`404 ${url}`);
    } catch (e) {
      if (i === 3) throw e;
    }
    await new Promise((res) => setTimeout(res, 1000 * 2 ** i));
  }
  throw new Error(`failed ${url}`);
}

export async function loadSeason(season: string): Promise<HistorySeason> {
  const dir = new URL(`${season}/`, CACHE);
  mkdirSync(dir, { recursive: true });
  const files: Record<string, string> = {};
  for (const [k, rel] of Object.entries(FILES)) {
    const local = new URL(rel.replace('/', '_'), dir);
    if (!existsSync(local)) writeFileSync(local, await fetchText(`${HISTORY_SOURCE}/${season}/${rel}`));
    files[k] = readFileSync(local, 'utf8');
  }
  return buildSeason(season, files as any);
}

/** الموسم الحالي (الجولات 1–14) من ملف الاختبار اللي في الريبو */
export function loadCurrent(): ModelDataset {
  const p = new URL('../packages/core/test/fixtures/model-gw1-14.json.gz', import.meta.url);
  return JSON.parse(gunzipSync(readFileSync(p)).toString('utf8')) as ModelDataset;
}

/** أسعار المراهنات المجانية (football-data.co.uk): ملف لكل موسم، بيتخزن في .cache/odds */
export const ODDS_SOURCE = 'https://www.football-data.co.uk/mmz4281';
const ODDS_CACHE = new URL('../.cache/odds/', import.meta.url);
const oddsCode = (season: string) => season.slice(2, 4) + season.slice(5, 7); // 2025-26 → 2526

export async function loadOdds(season: string): Promise<string> {
  mkdirSync(ODDS_CACHE, { recursive: true });
  const local = new URL(`E0-${oddsCode(season)}.csv`, ODDS_CACHE);
  if (!existsSync(local)) writeFileSync(local, await fetchText(`${ODDS_SOURCE}/${oddsCode(season)}/E0.csv`));
  return readFileSync(local, 'utf8');
}

/** أسماء فرق الموسم الحالي من FPL (عن طريق الـ proxy بتاعنا)، متخزنة في .cache */
export async function currentTeamNames(): Promise<Record<number, string>> {
  mkdirSync(ODDS_CACHE, { recursive: true });
  const local = new URL('teams-current.json', ODDS_CACHE);
  if (!existsSync(local)) {
    const b = JSON.parse(await fetchText('https://fpl.flashoneg.com/api/fpl/bootstrap-static/'));
    writeFileSync(local, JSON.stringify(Object.fromEntries(b.teams.map((t: { id: number; name: string }) => [t.id, t.name]))));
  }
  return JSON.parse(readFileSync(local, 'utf8'));
}

/** يضيف الأهداف المتوقعة من السوق لكل ماتش في الموسم. بيرجع كام ماتش اتربط من كام. */
export async function attachMarket(ds: ModelDataset, season: string): Promise<{ matched: number; total: number }> {
  const names = ds.teamNames ?? (await currentTeamNames());
  ds.market = marketByFixture(parseOddsCsv(await loadOdds(season)), ds.fixtures, names);
  return { matched: Object.keys(ds.market).length, total: ds.fixtures.filter((f) => f.finished).length };
}
