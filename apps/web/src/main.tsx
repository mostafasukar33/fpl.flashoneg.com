import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './styles.css';
import './theme';
import { api, getToken } from './api';
import { navigate, useRoute } from './router';
import { Onboarding } from './screens/Onboarding';
import { Home } from './screens/Home';
import { More } from './screens/More';
import { Icon, PageSkeleton, type IconName } from './ui';
import type { FunctionComponent } from 'preact';

/**
 * الصفحات التانية بتتحمل لما تتفتح (الحزمة الأولى تفضل صغيرة)، وبعد أول شاشة بتتحمل كلها في الخلفية
 * عشان الـ service worker يكيّشها وتفتح من غير نت.
 */
type Loader = () => Promise<Record<string, FunctionComponent<any>>>;
const LOADERS: Record<string, Loader> = {
  Settings: () => import('./screens/Settings'),
  Inbox: () => import('./screens/Inbox'),
  Status: () => import('./screens/Status'),
  Plan: () => import('./screens/Plan'),
  Planner: () => import('./screens/Planner'),
  Model: () => import('./screens/Model'),
  Live: () => import('./screens/Live'),
  League: () => import('./screens/League'),
  Fdr: () => import('./screens/Fdr'),
  Players: () => import('./screens/Players'),
  Player: () => import('./screens/Player'),
  Compare: () => import('./screens/Compare'),
  Prices: () => import('./screens/Prices'),
  Season: () => import('./screens/Season'),
  Ledger: () => import('./screens/Ledger'),
  Rating: () => import('./screens/Rating'),
  Install: () => import('./screens/Install'),
};
const cache = new Map<string, FunctionComponent<any>>();
function prefetchAll() {
  const run = () => Object.values(LOADERS).forEach((l) => l().catch(() => {}));
  const w = window as any;
  setTimeout(() => (w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 5000 }) : run()), 2500);
}
function Lazy(p: { name: string; props?: Record<string, unknown>; load?: Loader }) {
  // الشاشة مربوطة باسمها: لو الاسم اتغير من غير remount (Settings ← Status مثلًا) منعرضش القديمة
  const [loaded, setLoaded] = useState<{ name: string; C: FunctionComponent<any> } | null>(null);
  const C = cache.get(p.name) ?? (loaded?.name === p.name ? loaded.C : null);
  useEffect(() => {
    if (cache.has(p.name)) return;
    let alive = true;
    (p.load ?? LOADERS[p.name]!)().then((m) => {
      cache.set(p.name, m[p.name]!);
      if (alive) setLoaded({ name: p.name, C: m[p.name]! });
    });
    return () => {
      alive = false;
    };
  }, [p.name]);
  return C ? <C {...(p.props ?? {})} /> : <PageSkeleton />;
}

const TABS: { path: string; label: string; icon: IconName }[] = [
  { path: '/', label: 'الرئيسية', icon: 'home' },
  { path: '/plan', label: 'الخطة', icon: 'plan' },
  { path: '/rating', label: 'تقييمي', icon: 'star' },
  { path: '/live', label: 'لايف', icon: 'live' },
  { path: '/league', label: 'الدوري', icon: 'trophy' },
  { path: '/more', label: 'المزيد', icon: 'grid' },
];
/** الشاشات اللي جوه "المزيد": التاب بتاعها يفضل منوّر */
const MORE = ['/more', '/inbox', '/planner', '/model', '/settings', '/status', '/fdr', '/players', '/player', '/compare', '/prices', '/season', '/install', '/ledger'];

function TabBar(p: { path: string; unread: number }) {
  return (
    <nav class="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/85 backdrop-blur-xl">
      <ul class="mx-auto flex max-w-lg px-1">
        {TABS.map((t) => {
          const on = p.path === t.path || (t.path === '/more' && MORE.includes(p.path));
          return (
            <li class="flex-1" key={t.path}>
              <a
                href={t.path}
                aria-current={on ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  if (on) window.scrollTo({ top: 0, behavior: 'smooth' });
                  if (p.path !== t.path) navigate(t.path);
                }}
                class="press flex min-h-[60px] flex-col items-center justify-center gap-0.5 pt-1.5 text-[13px] font-semibold"
              >
                <span class={`relative grid h-8 w-14 place-items-center rounded-full transition-colors ${on ? 'bg-brand/15 text-brand' : 'text-mute'}`}>
                  <Icon name={t.icon} class="h-[22px] w-[22px]" stroke={on ? 2.2 : 1.8} />
                  {t.path === '/more' && p.unread > 0 && (
                    <span class="absolute -top-1 end-1.5 min-w-[18px] rounded-full bg-bad px-1 text-center text-[11px] font-bold leading-[18px] text-white ring-2 ring-bg">
                      {p.unread > 9 ? '9+' : p.unread}
                    </span>
                  )}
                </span>
                <span class={on ? 'text-ink' : 'text-mute'}>{t.label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function UpdateBanner() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      location.reload();
    });
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      if (!reg) return;
      const check = () => {
        if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
      };
      check();
      reg.addEventListener('updatefound', () => {
        reg.installing?.addEventListener('statechange', check);
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    });
  }, []);
  if (!waiting) return null;
  return (
    <div class="pop fade-in fixed inset-x-3 bottom-24 z-30 mx-auto flex max-w-lg items-center justify-between gap-3 rounded-2xl border border-line bg-raise p-3">
      <span class="flex items-center gap-2 text-sm font-semibold">
        <Icon name="download" class="h-5 w-5 text-brand" />
        في نسخة جديدة من الأبلكيشن
      </span>
      <button class="press min-h-11 rounded-xl bg-brand px-4 font-bold text-onbrand" onClick={() => waiting.postMessage({ type: 'SKIP_WAITING' })}>
        حدّث
      </button>
    </div>
  );
}

function App() {
  const { path, search } = useRoute();
  const [unread, setUnread] = useState(0);
  const [tick, setTick] = useState(0);
  const authed = !!getToken();

  // أول مرة: الـ onboarding
  useEffect(() => {
    if (!authed && path !== '/onboarding' && path !== '/install') navigate('/onboarding', true);
  }, [authed, path]);

  // الإشعارات: عدد اللي متقريش، والـ badge، ورسايل الـ service worker
  useEffect(() => {
    if (!authed) return;
    const refresh = () =>
      api<{ unread: number }>('GET', '/api/inbox')
        .then((r) => {
          setUnread(r.unread);
          const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
          if (r.unread) nav.setAppBadge?.(r.unread).catch(() => {});
          else nav.clearAppBadge?.().catch(() => {});
        })
        .catch(() => {});
    refresh();
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'NAVIGATE') navigate(e.data.url);
      if (e.data?.type === 'PUSH') {
        refresh();
        setTick((x) => x + 1);
      }
    };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    const onVis = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onMsg);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [authed, path]);

  let screen;
  if (path === '/install') screen = <Lazy name="Install" />;
  else if (!authed || path === '/onboarding') screen = <Onboarding />;
  else if (path === '/settings') screen = <Lazy name="Settings" />;
  else if (path === '/inbox') screen = <Lazy name="Inbox" key={tick} props={{ focus: Number(new URLSearchParams(search).get('id')) || null, onRead: setUnread }} />;
  else if (path === '/status') screen = <Lazy name="Status" />;
  else if (path === '/plan') screen = <Lazy name="Plan" />;
  else if (path === '/planner') screen = <Lazy name="Planner" />;
  else if (path === '/model') screen = <Lazy name="Model" />;
  else if (path === '/live') screen = <Lazy name="Live" />;
  else if (path === '/league') screen = <Lazy name="League" key={search} />;
  else if (path === '/more') screen = <More unread={unread} />;
  else if (path === '/fdr') screen = <Lazy name="Fdr" />;
  else if (path === '/players') screen = <Lazy key={search} name="Players" />;
  else if (path === '/player') screen = <Lazy key={search} name="Player" />;
  else if (path === '/compare') screen = <Lazy key={search} name="Compare" />;
  else if (path === '/prices') screen = <Lazy name="Prices" />;
  else if (path === '/season') screen = <Lazy name="Season" />;
  else if (path === '/ledger') screen = <Lazy name="Ledger" />;
  else if (path === '/rating') screen = <Lazy key={search} name="Rating" />;
  else screen = <Home key={tick} />;

  const showTabs = authed && path !== '/onboarding';
  return (
    <div class={`mx-auto min-h-dvh max-w-lg ${showTabs ? 'pb-28' : ''}`}>
      {screen}
      {showTabs && <TabBar path={path} unread={unread} />}
      <UpdateBanner />
    </div>
  );
}

render(<App />, document.getElementById('app')!);
prefetchAll();
