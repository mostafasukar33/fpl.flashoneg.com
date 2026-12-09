/**
 * يبني ملف بيانات الموديل (للـ backtest والاختبارات) من بيانات FPL الخام.
 * الاستخدام: npx vite-node scripts/model-dataset.ts <مجلد فيه boot.json وfixtures.json وlive1..N.json> <آخر جولة> <ملف الناتج .json.gz>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { extractGameweek, slimFixture, priorFromBootstrap, type ModelDataset } from '../packages/core/src/index';

const [dir, lastArg, out] = process.argv.slice(2);
if (!dir || !lastArg || !out) throw new Error('usage: model-dataset.ts <dir> <lastGw> <out.json.gz>');
const last = Number(lastArg);
const boot = JSON.parse(readFileSync(`${dir}/boot.json`, 'utf8'));
const fixtures = (JSON.parse(readFileSync(`${dir}/fixtures.json`, 'utf8')) as any[]).map(slimFixture);
const info = new Map<number, { team: number; type: number }>(boot.elements.map((p: any) => [p.id, { team: p.team, type: p.element_type }]));
const ds: ModelDataset = {
  players: boot.elements.map((p: any) => ({ id: p.id, team: p.team, type: p.element_type, name: p.web_name })),
  fixtures,
  gws: {},
  teams: [],
  teamIds: boot.teams.map((t: any) => t.id),
  prior: priorFromBootstrap(boot.teams),
};
for (let g = 1; g <= last; g++) {
  const live = JSON.parse(readFileSync(`${dir}/live${g}.json`, 'utf8'));
  const { players, teams } = extractGameweek(g, live, fixtures, info);
  ds.gws[g] = players;
  ds.teams.push(...teams);
}
// نشيل الأصفار الكتير عشان الحجم: اللاعب اللي ملعبش ومجابش نقط مش محتاج صف
for (const g of Object.keys(ds.gws)) ds.gws[Number(g)] = ds.gws[Number(g)]!.filter((r) => r.min > 0 || r.pts !== 0);
const json = JSON.stringify(ds, (_k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v));
writeFileSync(out, gzipSync(json, { level: 9 }));
console.log(`players=${ds.players.length} rows=${Object.values(ds.gws).reduce((a, r) => a + r.length, 0)} teamMatches=${ds.teams.length} bytes=${gzipSync(json).length}`);
