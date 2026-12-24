import { useState, useEffect } from 'preact/hooks';
import { verifiedRows, checkChoice, moveBrief, scoutStart, simplerMove, type ScoutXI, type TeamSummary } from '@fpl/core';
import type { PlanResult, OptionView } from '../brainTypes';
import { cairo, Signed } from '../ui';
import { newsTags } from '../newsMatch';

type Story = {title:string; desc?:string; at:number; link:string; source?:string};
const stamp = (ms:number) => cairo(ms,{day:'numeric',month:'short'});
const role = (n:number|null) => n == null ? 'غير محدد' : String(n);
export function Deadline({r,opt,team,deadline}:{r:PlanResult;opt:OptionView;team:TeamSummary;deadline:number}) {
  const [rows,setRows] = useState<ScoutXI[] | null>(null);
  const [stories,setStories] = useState<Story[]>([]);
  const [now,setNow] = useState(Date.now);
  useEffect(() => {
    const ctrl = new AbortController();
    const pull = () => {
      setNow(Date.now());
      fetch('/api/scout-xi',{signal:ctrl.signal}).then(res => res.ok ? res.json() : null)
        .then(x => setRows(Array.isArray(x?.rows) ? x.rows : [])).catch(() => setRows([]));
      fetch('/api/team-news',{signal:ctrl.signal}).then(res => res.ok ? res.json() : null)
        .then(x => setStories(!x?.stale && Array.isArray(x?.items) ? x.items : [])).catch(() => setStories([]));
    };
    pull();
    const timer = setInterval(pull, 15 * 60000);
    return () => { clearInterval(timer); ctrl.abort(); };
  },[r]);
  const roll = r.options.find(o => o.kind === 'roll');
  if (!roll || !r.facts || !r.matches) return null;
  if (!(deadline > now) || !r.playersAt || now - r.playersAt > 24*3600000)
    return <p class="text-xs text-warn">حدّث الخطة قبل ما تعتمد على بيانات المشاركة.</p>;
  const pm = new Map(r.players.map(p => [p.id,p]));
  const name = (id:number) => pm.get(id)?.name ?? String(id);
  const ids = [...new Set([...opt.moves.flatMap(m=>[m.in,m.out]),opt.lineup.captain,...opt.lineup.xi,...opt.lineup.bench])];
  const verified = verifiedRows(rows ?? [], r.facts);
  const risks = new Set<number>();
  const cards = ids.map(id => {
    const p = pm.get(id)!;
    const f = r.facts![id];
    const prediction = scoutStart(f,r.matches!,verified,now);
    const update = r.updates?.find(u => u.id === id);
    const doubt = (update?.chance ?? 100) < 100;
    const crowded = r.congested?.includes(id);
    if (prediction?.starts === false || p.pStart < 0.65 || doubt) risks.add(id);
    const story = stories.find(x => now >= x.at && now-x.at < 72*3600000 && newsTags(x,[p],[],{}).length);
    return {id,p,f,prediction,update,crowded,story};
  });
  const choice = checkChoice(opt,roll,risks);
  const one = simplerMove(opt,opt.singles ?? [],risks);
  const ready = one && one.points > roll.nextPoints && cards.some(c => c.id === one.in && c.prediction?.starts);
  const starters = opt.lineup.xi.filter(id => risks.has(id));
  const covered = cards.filter(c => c.prediction).length;
  return <details class="rounded-2xl border border-line bg-card px-4 py-3 text-sm">
    <summary class="cursor-pointer font-bold">
      مراجعة قبل الديدلاين
      <span class="block text-xs font-semibold text-brand">
        {choice.pause ? 'استنى قبل الشرا · راجع ' + choice.uncertain.map(name).join('، ') :
          ready ? `تبديلة واحدة تكفي للجولة دي · ${name(one.in)} مكان ${name(one.out)}` :
          starters.length ? 'راجع الأساسيين · ' + starters.map(name).join('، ') :
          rows === null ? 'بنراجع التشكيلات…' : `توقعات البداية متاحة لـ ${covered} من ${ids.length}`}
      </span>
    </summary>
    <p class="mt-3 text-xs text-mute">مقارنة تجريبية من غير شيبس، مش بتغيّر خطتك أو إشعاراتك.</p>
    {opt.moves.length > 0 && <div class="my-2">
      <p>صافي الخطة قدام التخزين <Signed v={choice.net} tone /> نقطة الجولة دي.</p>
      {opt.singles?.map(s => <p key={s.in} class="text-xs"><bdi>{name(s.in)}</bdi> مكان <bdi>{name(s.out)}</bdi> لوحدها <Signed v={s.points-roll.nextPoints} tone /> بعد الخصم</p>)}
      {one && <p class="text-xs text-mute">الفرق عن الخطة الكاملة أقل من عُشر نقطة أو التبديلة لوحدها أحسن. راجع تأثير الباقي على الجولات الجاية.</p>}
      {opt.moves.map(m => {
        const a = pm.get(m.out), b = pm.get(m.in), sell = team.squad.find(p=>p.id===m.out)?.sell;
        if (!a || !b || sell == null) return null;
        const x = moveBrief(a,b,sell);
        return <p class="mt-2 text-xs" key={m.in}><bdi>{b.name}</bdi> بدل <bdi>{a.name}</bdi> · فرق توقع اللاعبَين على {x.n} جولات قبل الدكة والخصم <Signed v={x.gain} tone /> · فرق البنك <Signed v={x.bank/10} /> مليون
          {x.buyBack > 0 && ` · ترجيع ${a.name} بسعر النهارده هيكلفك زيادة ${(x.buyBack/10).toFixed(1)} مليون`}</p>;
      })}
    </div>}
    <a class="text-brand text-xs" href="https://www.fantasyfootballscout.co.uk/team-news" target="_blank" rel="noopener noreferrer">تشكيلات Scout المتوقعة ↗</a>
    <p class="text-xs text-mute">النسبة تقدير الموديل للبداية. توقع الصحافة مش تشكيل رسمي. البيانات الناقصة مش دليل غياب.</p>
    {cards.map(({id,p,f,prediction,update,crowded,story}) => <details key={id} class="mt-2 border-t border-line pt-2 text-xs" open={risks.has(id) || !!f?.changed}>
      <summary class="cursor-pointer">
      <b class={risks.has(id) ? 'text-warn' : ''}><bdi>{p.name}</bdi> · {Math.round(p.pStart*100)}%</b>
      {prediction ? ` · ${prediction.starts ? 'متوقع يبدأ' : 'خارج التشكيل المتوقع'} (${stamp(prediction.day)})` : ' · مفيش تشكيل موثوق للماتش'}
      {story && ' · خبر'}
      </summary>
      {!update?.news && !crowded && !f?.pen && !f?.corners && !f?.direct && !story && 'مفيش تفاصيل إضافية متاحة.'}
      {crowded && ' · راجع التدوير لضغط الماتشات'}
      {update?.chance != null && ` · إتاحة FPL ${update.chance}%`}
      {update?.news && <p dir="auto">{update.news}</p>}
      {f?.pen != null && ` · ترتيب البلنتيات ${f.pen}`}
      {f?.corners != null && ` · ترتيب الركنيات والثابتة غير المباشرة ${f.corners}`}
      {f?.direct != null && ` · ترتيب الضربات الحرة المباشرة ${f.direct}`}
      {f?.changed && <p class="text-warn">ترتيب البلنتيات اتغير من {role(f.changed.from)} لـ{role(f.pen)} يوم {stamp(f.changed.at)}</p>}
      {story && <a dir="auto" class="block text-brand" href={story.link} target="_blank" rel="noopener noreferrer">{story.title} · {story.source} · {stamp(story.at)} ↗</a>}
    </details>)}
  </details>;
}
