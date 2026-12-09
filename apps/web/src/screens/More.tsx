import { navigate } from '../router';
import { APP_VERSION } from '../version';

const ITEMS: { path: string; icon: string; label: string; hint: string }[] = [
  { path: '/inbox', icon: '🔔', label: 'الإشعارات', hint: 'كل اللي وصلك، حتى لو الإشعار فاتك' },
  { path: '/rating', icon: '🏅', label: 'تقييم الفريق', hint: 'فريقك من 100 قدام أحسن فريق بنفس فلوسك، ونقط ضعفه، وقيّم أي فريق تاني' },
  { path: '/ledger', icon: '📒', label: 'سجل القرارات', hint: 'الأبلكيشن اقترح إيه وانت عملت إيه، وكل واحد جاب كام' },
  { path: '/season', icon: '📈', label: 'موسمي', hint: 'ترتيبك ونقطك جولة بجولة، والكابتن، وتقويم الشيبس' },
  { path: '/players', icon: '🔎', label: 'كل اللعيبة', hint: 'دوّر وفلتر ورتّب بتوقعنا، والديفرنشال، وقارن' },
  { path: '/fdr', icon: '📅', label: 'صعوبة الماتشات', hint: 'من موديلنا: للهجوم وللدفاع، والدبل والبلانك' },
  { path: '/prices', icon: '💷', label: 'الأسعار', hint: 'مين هيغلى ومين هيرخص الليلة، وأثره على فلوس بيعك' },
  { path: '/planner', icon: '🧮', label: 'المخطط', hint: 'جرّب تبديلات بإيدك على 6 جولات' },
  { path: '/model', icon: '🎯', label: 'دقة الموديل', hint: 'توقعنا كذا وحصل كذا، جولة بجولة' },
  { path: '/settings', icon: '⚙️', label: 'الإعدادات', hint: 'الإشعارات، والدوريات، والمساعد، والفريق' },
  { path: '/install', icon: '📲', label: 'التنزيل على الأيفون', hint: 'شرح بالصور، ولو الإشعارات مش واصلة' },
  { path: '/status', icon: '🩺', label: 'حالة النظام', hint: 'آخر تشغيلة، وآخر إشعار، وFPL شغال ولا لأ' },
];

export function More(p: { unread: number }) {
  return (
    <main class="pt-safe space-y-3 px-4">
      <h1 class="mt-2 text-lg font-bold">المزيد</h1>
      <ul class="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
        {ITEMS.map((i) => (
          <li key={i.path}>
            <button class="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start" onClick={() => navigate(i.path)}>
              <span class="text-xl">{i.icon}</span>
              <span class="min-w-0 flex-1">
                <span class="block font-medium">
                  {i.label}
                  {i.path === '/inbox' && p.unread > 0 && <span class="ms-2 rounded-full bg-bad px-2 text-xs text-white">{p.unread}</span>}
                </span>
                <span class="block text-xs text-mute">{i.hint}</span>
              </span>
              <span class="text-mute">‹</span>
            </button>
          </li>
        ))}
      </ul>
      <p class="text-center text-xs text-mute">
        نسخة <span class="ltr">{APP_VERSION}</span>
      </p>
    </main>
  );
}
