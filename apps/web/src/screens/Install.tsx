import type { ComponentChildren } from 'preact';
import { isStandalone } from '../push';
import { Card, Icon, Note, Page, PageHeader, type IconName } from '../ui';

/** رسومات بسيطة بالـ SVG (من غير صور تقيلة) لكل خطوة، بألوان الأبلكيشن */
const Phone = (p: { children: ComponentChildren }) => (
  <svg viewBox="0 0 200 260" class="mx-auto h-56 w-auto" aria-hidden direction="rtl">
    <rect x="20" y="4" width="160" height="252" rx="26" fill="#0b0f14" stroke="#223040" stroke-width="3" />
    <rect x="76" y="12" width="48" height="12" rx="6" fill="#18222d" />
    {p.children}
  </svg>
);

const Hi = (p: { x: number; y: number; w: number; h: number; r?: number }) => (
  <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={p.r ?? 8} fill="none" stroke="#34d399" stroke-width="3">
    <animate attributeName="opacity" values="1;.35;1" dur="1.6s" repeatCount="indefinite" />
  </rect>
);

/** 1) Safari: صفحة الأبلكيشن وشريط تحت فيه زرار المشاركة */
const Step1 = () => (
  <Phone>
    <rect x="34" y="34" width="132" height="14" rx="7" fill="#18222d" />
    <text x="100" y="44" font-size="8" text-anchor="middle" fill="#8b98a5">fpl.flashoneg.com</text>
    <rect x="40" y="60" width="120" height="40" rx="8" fill="#121a23" />
    <rect x="40" y="108" width="120" height="60" rx="8" fill="#121a23" />
    <rect x="40" y="176" width="120" height="30" rx="8" fill="#121a23" />
    <rect x="28" y="214" width="144" height="32" rx="0" fill="#18222d" />
    {[50, 78, 128, 152].map((x) => (
      <circle key={x} cx={x} cy="230" r="4" fill="#8b98a5" />
    ))}
    {/* زرار المشاركة: مربع وسهم لفوق */}
    <g transform="translate(100 230)" stroke="#e6edf3" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="M-6 -2 v9 h12 v-9" />
      <path d="M0 -9 v10 M-4 -5 l4 -4 l4 4" />
    </g>
    <Hi x={86} y={216} w={28} h={28} />
  </Phone>
);

/** 2) قايمة المشاركة: "إضافة إلى الشاشة الرئيسية" */
const Step2 = () => (
  <Phone>
    <rect x="28" y="60" width="144" height="188" rx="18" fill="#18222d" />
    <rect x="86" y="68" width="28" height="4" rx="2" fill="#223040" />
    {[
      ['نسخ', 84],
      ['إضافة إلى قائمة القراءة', 112],
      ['إضافة إلى الشاشة الرئيسية', 140],
      ['إضافة إشارة مرجعية', 168],
    ].map(([t, y]) => (
      <g key={t}>
        <rect x="38" y={y as number} width="124" height="22" rx="6" fill="#121a23" />
        <text x="150" y={(y as number) + 15} font-size="8.5" text-anchor="start" fill="#e6edf3">
          {t}
        </text>
      </g>
    ))}
    <g transform="translate(50 151)" stroke="#e6edf3" stroke-width="1.6" fill="none">
      <rect x="-6" y="-6" width="12" height="12" rx="3" />
      <path d="M0 -3 v6 M-3 0 h6" />
    </g>
    <Hi x={36} y={138} w={128} h={26} />
  </Phone>
);

/** 3) شاشة "إضافة": الاسم والأيقونة وزرار إضافة فوق */
const Step3 = () => (
  <Phone>
    <rect x="28" y="30" width="144" height="120" rx="12" fill="#18222d" />
    <text x="44" y="48" font-size="9" fill="#22d3ee" text-anchor="end">إضافة</text>
    <text x="156" y="48" font-size="9" fill="#8b98a5" text-anchor="start">إلغاء</text>
    <rect x="128" y="62" width="30" height="30" rx="7" fill="url(#g)" />
    <defs>
      <linearGradient id="g" x1="0" x2="1">
        <stop offset="0" stop-color="#22d3ee" />
        <stop offset="1" stop-color="#34d399" />
      </linearGradient>
    </defs>
    <text x="143" y="81" font-size="8" text-anchor="middle" fill="#0b0f14" font-weight="700">FPL</text>
    <rect x="40" y="66" width="80" height="20" rx="5" fill="#121a23" />
    <text x="112" y="79" font-size="8.5" text-anchor="start" fill="#e6edf3">FPL Pro</text>
    <Hi x={34} y={36} w={30} h={18} r={6} />
  </Phone>
);

/** 4) الشاشة الرئيسية: أيقونة FPL Pro */
const Step4 = () => (
  <Phone>
    {[0, 1, 2, 3].flatMap((r) =>
      [0, 1, 2, 3].map((c) => {
        const x = 38 + c * 34;
        const y = 40 + r * 40;
        const app = r === 2 && c === 1;
        return <rect key={`${r}-${c}`} x={x} y={y} width="26" height="26" rx="7" fill={app ? 'url(#g2)' : '#18222d'} />;
      }),
    )}
    <defs>
      <linearGradient id="g2" x1="0" x2="1">
        <stop offset="0" stop-color="#22d3ee" />
        <stop offset="1" stop-color="#34d399" />
      </linearGradient>
    </defs>
    <text x="85" y="137" font-size="7" text-anchor="middle" fill="#0b0f14" font-weight="700">FPL</text>
    <text x="85" y="154" font-size="6.5" text-anchor="middle" fill="#e6edf3">FPL Pro</text>
    <Hi x={68} y={116} w={34} h={42} />
  </Phone>
);

/** 5) طلب الإشعارات: "سماح" */
const Step5 = () => (
  <Phone>
    <rect x="34" y="40" width="132" height="60" rx="8" fill="#121a23" />
    <rect x="40" y="96" width="120" height="84" rx="14" fill="#223040" />
    <text x="100" y="116" font-size="8" text-anchor="middle" fill="#e6edf3">"FPL Pro" عايز يبعتلك</text>
    <text x="100" y="128" font-size="8" text-anchor="middle" fill="#e6edf3">إشعارات</text>
    <line x1="40" y1="146" x2="160" y2="146" stroke="#0b0f14" />
    <line x1="100" y1="146" x2="100" y2="180" stroke="#0b0f14" />
    <text x="130" y="166" font-size="9" text-anchor="middle" fill="#22d3ee" font-weight="700">سماح</text>
    <text x="70" y="166" font-size="9" text-anchor="middle" fill="#8b98a5">عدم السماح</text>
    <Hi x={102} y={149} w={56} h={28} />
  </Phone>
);

const STEPS: { title: string; body: ComponentChildren; art: () => preact.JSX.Element }[] = [
  { title: 'افتح الموقع في Safari', body: <>لازم Safari بالذات (مش Chrome). ودوس على زرار المشاركة تحت (المربع اللي طالع منه سهم). على الآيباد بيبقى فوق.</>, art: Step1 },
  { title: 'إضافة إلى الشاشة الرئيسية', body: <>انزل في القايمة لحد <b>إضافة إلى الشاشة الرئيسية</b> (Add to Home Screen). لو مش لاقيها، اضغط "تعديل الإجراءات" تحت وضيفها.</>, art: Step2 },
  { title: 'اضغط "إضافة"', body: <>سيب الاسم FPL Pro زي ما هو، ودوس <b>إضافة</b> فوق.</>, art: Step3 },
  { title: 'افتحه من الأيقونة', body: <>من دلوقتي افتح الأبلكيشن من الأيقونة دي بس، مش من Safari. هيفتح ملو الشاشة زي أي أبلكيشن.</>, art: Step4 },
  { title: 'شغّل الإشعارات', body: <>جوه الأبلكيشن هيطلب منك الإشعارات: اضغط <b>سماح</b>. وبعدها من الإعدادات جرّب "ابعت إشعار تجربة".</>, art: Step5 },
];

const TIPS: [IconName, ComponentChildren][] = [
  ['phone', 'اتأكد إنك فاتح من الأيقونة مش من Safari.'],
  ['settings', <>إعدادات الأيفون ← الإشعارات ← <b>FPL Pro</b> ← "السماح بالإشعارات" شغال.</>],
  ['moon', 'وضع التركيز (Focus) أو "عدم الإزعاج" ممكن يأخر الإشعارات.'],
  ['refresh', 'لو مسحت الأيقونة ونزّلتها تاني، شغّل الإشعارات تاني من الإعدادات جوه الأبلكيشن.'],
  ['server', 'صفحة "حالة النظام" فيها آخر إشعار اتبعت ونتيجته.'],
];

export function Install() {
  const standalone = isStandalone();
  return (
    <Page>
      <PageHeader title="تنزيل الأبلكيشن" sub="على الأيفون، في 5 خطوات" back="/settings" />
      <Note kind="info">على الأيفون الإشعارات بتشتغل بس لما الأبلكيشن يبقى متنزّل على الشاشة الرئيسية (iOS 16.4 أو أحدث).</Note>
      {standalone && <Note kind="ok">الأبلكيشن متنزّل عندك فعلًا. لو الإشعارات مش واصلة، شوف آخر الصفحة.</Note>}
      {STEPS.map((s, i) => {
        const Art = s.art;
        return (
          <Card key={i}>
            <div class="mb-3 flex items-center gap-3">
              <span class="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-onbrand">{i + 1}</span>
              <h2 class="text-base font-bold">{s.title}</h2>
            </div>
            <div class="rounded-xl bg-card2 py-3">
              <Art />
            </div>
            <p class="mt-3 text-[17px] leading-7">{s.body}</p>
          </Card>
        );
      })}
      <Card title="لو الإشعارات مش واصلة" flush>
        <ul class="divide-y divide-line border-t border-line">
          {TIPS.map(([icon, t], i) => (
            <li key={i} class="flex items-start gap-3 px-4 py-3 text-sm leading-6">
              <Icon name={icon} class="mt-0.5 h-[18px] w-[18px] shrink-0 text-mute" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </Card>
    </Page>
  );
}
