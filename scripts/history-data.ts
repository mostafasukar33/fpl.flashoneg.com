/**
 * تحميل بيانات المواسم اللي فاتت (مجانية، رخصة MIT) من ريبو vaastav/Fantasy-Premier-League على GitHub،
 * وتخزينها في .cache/history (مش في git). أي جلسة جاية بتنزّلها لوحدها بأمر واحد.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildSeason, type HistorySeason, type ModelDataset } from '../packages/core/src/index';

export const HISTORY_SOURCE = 'https://raw.githubusercontent.com/vaastav/Fantasy-Premier-League/master/data';
/**
 * المواسم اللي فيها xG و"بدأ الماتش" من أول جولة. 2021/22 مفيهوش xG خالص، و2022/23 الـ xG والـ starts فيه بيبدأوا من الجولة 16 بس،
 * فالاتنين برا التدريب.
 */
export const TRAIN_SEASONS = ['2023-24', '2024-25'];
export const HOLDOUT_SEASON = '2025-26';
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
