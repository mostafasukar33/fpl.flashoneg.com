import { expect, it } from 'vitest';
import { parseScout } from '../src/scout';
import { verifiedRows, scoutStart, nextMatches, playerFacts } from '@fpl/core';

const now = Date.UTC(2026,11,24,9);
const images = Array.from({length:11},(_,i)=>`<img src="/110x140/${i+1}.png?v=2026">`).join('');
const html = `<li data-team-code="ars"><strong>Next Match:</strong> Crystal Palace (A)</div>
  <div class="scout-picks-pitch">${images}</div><em>Last Updated Wed 23rd Dec</em></li>`;
const fixture = {id:1, event:17,kickoff:'2026-12-26T15:00:00Z',home:2,away:1,finished:false,hs:null,as:null};
const teams = {1:'ARS',2:'CRY'};
const matches = nextMatches([fixture],17,teams);
const f = {club:'ARS', code:1,pen:1,corners:null,direct:null};

it('يربط التوقع بالكود والنادي والخصم والملعب',()=>{
  const rows = parseScout(html,now);
  expect(verifiedRows(rows,{1:f})).toEqual([]);
  const facts = Object.fromEntries(rows[0]!.codes.map(code => [code,{...f,code}]));
  expect(verifiedRows(rows,facts)).toEqual(rows);
  expect(scoutStart(f,matches,rows,now)?.starts).toBe(true);
  expect(scoutStart({...f,code:20},matches,rows,now)?.starts).toBe(false);
  for(const x of [{home:true},{opponent:'EVE'},{club:'CHE'}])
    expect(scoutStart(f,matches,[{...rows[0]!,...x}],now)).toBeNull();
});
it('تشكيل ناقص أو مكرر أو قديم أو دبل مش دليل غياب',()=>{
  const rows = parseScout(html,now);
  expect(parseScout(html.replace('/11.png','/1.png'),now)).toEqual([]);
  expect(parseScout(html.replace('/11.png',''),now)).toEqual([]);
  expect(parseScout(html,now+72*3600000)).toEqual([]);
  expect(scoutStart(f,matches,rows,now+72*3600000)).toBeNull();
  expect(scoutStart(f,nextMatches([fixture,fixture],17,teams),rows,now)).toBeNull();
  expect(scoutStart(f,matches,[...rows,...rows],now)).toBeNull();
});
it('يرصد تغيير الترتيب بنفس النادي بس ومش أول قراءة',()=>{
  const p = {team:1,code:1,id:8,penalties_order:1};
  const first = playerFacts([p],teams,{},now);
  expect(first[8]?.changed).toBeUndefined();
  const next = playerFacts([{...p,penalties_order:2}],teams,first,now+5);
  expect(next[8]?.changed).toEqual({from:1,at:now+5});
  expect(playerFacts([{...p,team:2}],teams,next,now+10)[8]?.changed).toBeUndefined();
  expect(playerFacts([{...p,penalties_order:2}],teams,next,now+8*86400000)[8]?.changed).toBeUndefined();
});
