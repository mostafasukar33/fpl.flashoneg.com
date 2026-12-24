import { expect, it } from 'vitest';
import { checkChoice, moveBrief, simplerMove, singleMoves, type PlanInput, type PlanOption, type PlanPlayer } from '../src/index';

const players: PlanPlayer[] = Array.from({length:17},(_,i)=>({
  id:i, team:i, name:String(i), price:50, pStart:0.9, owned:0,
  pos:i<2?'GKP':i<7?'DEF':i<12?'MID':'FWD', xp:[i,2,2,1],
}));
const input: PlanInput = {players, squad:players.slice(0,15).map(p=>({id:p.id,sell:50})),bank:0,ft:2,gws:[1,2]};
const option: PlanOption = {moves:[{out:13,in:15},{out:14,in:16}],hits:0,ftAfter:1,kind:'safe',objective:5,nextPoints:61,gain:4};
it('التبديلة المنفردة تحترم الميزانية واللاعب المقفول والحد الأدنى للبنك',()=>{
  expect(singleMoves(input,option)).toHaveLength(2);
  expect(singleMoves({...input,locked:[13]},option)).toHaveLength(1);
  expect(singleMoves({...input,reserve:1},option)).toHaveLength(0);
  expect(singleMoves({...input,squad:input.squad.map(p=>({...p,sell:49}))},option)).toHaveLength(0);
});
it('الخصم مرة واحدة وخطر الشرا يوقف البديل من غير تغيير الترشيح',()=>{
  const risks=new Set([15]);
  const result=checkChoice({...option,hits:1},{...option,nextPoints:56},risks);
  expect(result).toEqual({net:1,uncertain:[15],pause:true});
  const single=[{out:13,in:15,hits:0,points:61}];
  expect(simplerMove(option,single,risks)).toBeUndefined();
  expect(simplerMove(option,single,new Set())).toEqual(single[0]);
  expect(option.moves).toHaveLength(2);
});
it('فرق 3 جولات وتكلفة البيع محسوبين بسعر البيع الفعلي',()=>{
  expect(moveBrief(players[13]!,players[15]!,48)).toEqual({n:3,gain:2,bank:-2,buyBack:2});
});
