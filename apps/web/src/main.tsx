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

const TABS = [
  { path: '/', label: 'الرئيسية', icon: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
  { path: '/plan', label: 'الخطة', icon: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9' },
  { path: '/planner', label: 'المخطط', icon: 'M3 6h18M3 12h18M3 18h18M8 3v18' },
  { path: '/inbox', label: 'الإشعارات', icon: 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0' },
  { path: '/settings', label: 'الإعدادات', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' },
];

function TabBar(p: { path: string; unread: number }) {
  return (
    <nav class="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 backdrop-blur">
      <ul class="mx-auto flex max-w-lg">
        {TABS.map((t) => {
          const on = p.path === t.path;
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
                {t.path === '/inbox' && p.unread > 0 && (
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
