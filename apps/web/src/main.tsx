import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './styles.css';
import { api, getToken } from './api';
import { navigate, useRoute } from './router';
import { Onboarding } from './screens/Onboarding';
import { Home } from './screens/Home';
import { Settings } from './screens/Settings';
import { Inbox } from './screens/Inbox';
import { Status } from './screens/Status';
import { Plan } from './screens/Plan';
import { Planner } from './screens/Planner';
import { Model } from './screens/Model';
import { Live } from './screens/Live';
import { League } from './screens/League';
import { More } from './screens/More';
import { Skeleton } from './ui';
import type { FunctionComponent } from 'preact';

/** صفحات التحليل بتتحمل لما تتفتح بس (الحزمة الأولى تفضل صغيرة) */
const cache = new Map<string, FunctionComponent<any>>();
function Lazy(p: { name: string; load: () => Promise<Record<string, FunctionComponent<any>>> }) {
  const [C, setC] = useState<FunctionComponent<any> | null>(() => cache.get(p.name) ?? null);
  useEffect(() => {
    if (C) return;
    p.load().then((m) => {
      cache.set(p.name, m[p.name]!);
      setC(() => m[p.name]!);
    });
  }, [p.name]);
  return C ? <C /> : <main class="px-4 pt-safe"><Skeleton h="h-96" /></main>;
}

const TABS = [
  { path: '/', label: 'الرئيسية', icon: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
  { path: '/plan', label: 'الخطة', icon: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9' },
  { path: '/live', label: 'لايف', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2' },
  { path: '/league', label: 'الدوري', icon: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 6h3v2a3 3 0 0 1-3 3M7 6H4v2a3 3 0 0 0 3 3' },
  { path: '/more', label: 'المزيد', icon: 'M5 12h.01M12 12h.01M19 12h.01' },
];
/** الشاشات اللي جوه "المزيد": التاب بتاعها يفضل منوّر */
const MORE = ['/more', '/inbox', '/planner', '/model', '/settings', '/status', '/fdr', '/players', '/player', '/compare', '/prices'];

function TabBar(p: { path: string; unread: number }) {
  return (
    <nav class="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 backdrop-blur">
      <ul class="mx-auto flex max-w-lg">
        {TABS.map((t) => {
          const on = p.path === t.path || (t.path === '/more' && MORE.includes(p.path));
          return (
            <li class="flex-1" key={t.path}>
              <a
                href={t.path}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(t.path);
                }}
                class={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] ${on ? 'text-brand' : 'text-mute'}`}
              >
                <svg viewBox="0 0 24 24" class="h-6 w-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path d={t.icon} />
                </svg>
                {t.label}
                {t.path === '/more' && p.unread > 0 && (
                  <span class="absolute top-1.5 start-[calc(50%+6px)] min-w-5 rounded-full bg-bad px-1 text-center text-[11px] leading-5 text-white">{p.unread}</span>
                )}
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
    <div class="fixed inset-x-3 bottom-20 z-30 mx-auto flex max-w-lg items-center justify-between gap-3 rounded-2xl border border-brand/40 bg-card2 p-3 shadow-xl">
      <span class="text-sm">في تحديث جديد للأبلكيشن ✨</span>
      <button class="min-h-11 rounded-xl bg-brand px-4 font-semibold text-bg" onClick={() => waiting.postMessage({ type: 'SKIP_WAITING' })}>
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
    if (!authed && path !== '/onboarding') navigate('/onboarding', true);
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
  if (!authed || path === '/onboarding') screen = <Onboarding />;
  else if (path === '/settings') screen = <Settings />;
  else if (path === '/inbox') screen = <Inbox focus={Number(new URLSearchParams(search).get('id')) || null} onRead={setUnread} key={tick} />;
  else if (path === '/status') screen = <Status />;
  else if (path === '/plan') screen = <Plan />;
  else if (path === '/planner') screen = <Planner />;
  else if (path === '/model') screen = <Model />;
  else if (path === '/live') screen = <Live />;
  else if (path === '/league') screen = <League key={search} />;
  else if (path === '/more') screen = <More unread={unread} />;
  else if (path === '/fdr') screen = <Lazy name="Fdr" load={() => import('./screens/Fdr')} />;
  else if (path === '/players') screen = <Lazy key={search} name="Players" load={() => import('./screens/Players')} />;
  else if (path === '/player') screen = <Lazy key={search} name="Player" load={() => import('./screens/Player')} />;
  else if (path === '/compare') screen = <Lazy key={search} name="Compare" load={() => import('./screens/Compare')} />;
  else if (path === '/prices') screen = <Lazy name="Prices" load={() => import('./screens/Prices')} />;
  else screen = <Home key={tick} />;

  const showTabs = authed && path !== '/onboarding';
  return (
    <div class={`mx-auto min-h-dvh max-w-lg ${showTabs ? 'pb-24' : ''}`}>
      {screen}
      {showTabs && <TabBar path={path} unread={unread} />}
      <UpdateBanner />
    </div>
  );
}

render(<App />, document.getElementById('app')!);
