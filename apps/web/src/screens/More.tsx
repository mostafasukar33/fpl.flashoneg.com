import { navigate } from '../router';
import { APP_VERSION } from '../version';
import { Badge, IconTile, Page, PageHeader, Row, type IconName, type Tone } from '../ui';

interface Item {
  path: string;
  icon: IconName;
  tone: Tone;
  label: string;
  hint: string;
}

/** المزيد: متقسمة مجموعات عشان العين تلاقي اللي عاوزاه بسرعة */
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'فريقك',
    items: [
      { path: '/inbox', icon: 'bell', tone: 'bad', label: 'الإشعارات', hint: 'كل اللي وصلك، حتى لو الإشعار فاتك' },
      { path: '/rating', icon: 'medal', tone: 'warn', label: 'تقييم الفريق', hint: 'فريقك من 100، ونقط ضعفه، وقيّم أي فريق تاني' },
      { path: '/season', icon: 'chart', tone: 'brand', label: 'موسمي', hint: 'ترتيبك ونقطك جولة بجولة، والكابتن، والشيبس' },
      { path: '/ledger', icon: 'book', tone: 'info', label: 'سجل القرارات', hint: 'الأبلكيشن اقترح إيه وانت عملت إيه، وكل واحد جاب كام' },
    ],
  },
  {
    title: 'التحليل',
    items: [
      { path: '/players', icon: 'search', tone: 'cyan', label: 'كل اللعيبة', hint: 'دوّر وفلتر ورتّب بتوقعنا، والديفرنشال، وقارن' },
      { path: '/planner', icon: 'sliders', tone: 'brand', label: 'المخطط', hint: 'جرّب تبديلات بإيدك على 6 جولات' },
      { path: '/fdr', icon: 'calendar', tone: 'info', label: 'صعوبة الماتشات', hint: 'للهجوم وللدفاع، والدبل والبلانك' },
      { path: '/prices', icon: 'pound', tone: 'warn', label: 'الأسعار', hint: 'مين هيغلى ومين هيرخص الليلة' },
      { path: '/model', icon: 'target', tone: 'cyan', label: 'دقة الموديل', hint: 'توقعنا كذا وحصل كذا، جولة بجولة' },
    ],
  },
  {
    title: 'الأبلكيشن',
    items: [
      { path: '/settings', icon: 'settings', tone: 'mute', label: 'الإعدادات', hint: 'الإشعارات، والدوريات، والمساعد، والشكل' },
      { path: '/install', icon: 'phone', tone: 'mute', label: 'التنزيل على الأيفون', hint: 'شرح بالصور، ولو الإشعارات مش واصلة' },
      { path: '/status', icon: 'server', tone: 'mute', label: 'حالة النظام', hint: 'آخر تشغيلة، وآخر إشعار، وFPL شغال ولا لأ' },
    ],
  },
];

export function More(p: { unread: number }) {
  return (
    <Page>
      <PageHeader title="المزيد" />
      {GROUPS.map((g) => (
        <section key={g.title}>
          <h2 class="mb-1.5 px-1 text-xs font-semibold text-mute">{g.title}</h2>
          <ul class="card divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
            {g.items.map((i) => (
              <li key={i.path}>
                <Row
                  onClick={() => navigate(i.path)}
                  icon={<IconTile icon={i.icon} tone={i.tone} />}
                  title={<span class="font-semibold">{i.label}</span>}
                  sub={i.hint}
                  end={i.path === '/inbox' && p.unread > 0 ? <Badge tone="bad">{p.unread} جديد</Badge> : undefined}
                  chevron
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p class="pt-2 text-center text-xs text-faint">
        FPL Pro · نسخة <span class="ltr">{APP_VERSION}</span>
      </p>
    </Page>
  );
}
