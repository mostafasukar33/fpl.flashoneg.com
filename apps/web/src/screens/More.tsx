import { navigate } from '../router';
import { APP_VERSION } from '../version';
import { Badge, IconTile, Page, PageHeader, Row, type IconName, type Tone } from '../ui';

interface Item {
  path: string;
  icon: IconName;
  tone: Tone;
  label: string;

}

/** المزيد: متقسمة مجموعات عشان العين تلاقي اللي عاوزاه بسرعة */
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'فريقك',
    items: [
      { path: '/live', icon: 'live', tone: 'brand', label: 'لايف' },
      { path: '/rating', icon: 'star', tone: 'warn', label: 'تقييم الفريق' },
      { path: '/inbox', icon: 'bell', tone: 'bad', label: 'الإشعارات' },
      { path: '/season', icon: 'chart', tone: 'brand', label: 'موسمي' },
      { path: '/ledger', icon: 'book', tone: 'info', label: 'حاسب المساعد' },
    ],
  },
  {
    title: 'التحليل',
    items: [
      { path: '/players', icon: 'search', tone: 'cyan', label: 'كل اللاعبين' },
      { path: '/planner', icon: 'sliders', tone: 'brand', label: 'المخطط' },
      { path: '/fdr', icon: 'calendar', tone: 'info', label: 'صعوبة الماتشات' },
      { path: '/prices', icon: 'pound', tone: 'warn', label: 'الأسعار' },
      { path: '/model', icon: 'target', tone: 'cyan', label: 'دقة الموديل' },
    ],
  },
  {
    title: 'الأبلكيشن',
    items: [
      { path: '/settings', icon: 'settings', tone: 'mute', label: 'الإعدادات' },
      { path: '/install', icon: 'phone', tone: 'mute', label: 'التنزيل على الأيفون' },
      { path: '/status', icon: 'server', tone: 'mute', label: 'حالة النظام' },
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
