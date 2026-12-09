import { useEffect, useState } from 'preact/hooks';

/** عمق التنقل جوه الأبلكيشن: عشان زرار الرجوع يرجع للي قبله، ولو الشاشة اتفتحت من برّه (إشعار مثلًا) يروح لصفحة الأب */
const depth = () => (history.state && typeof history.state.d === 'number' ? (history.state.d as number) : 0);

export function navigate(to: string, replace = false) {
  const u = new URL(to, location.origin);
  if (replace) history.replaceState({ d: depth() }, '', u.pathname + u.search + u.hash);
  else history.pushState({ d: depth() + 1 }, '', u.pathname + u.search + u.hash);
  dispatchEvent(new PopStateEvent('popstate'));
  if (u.hash) setTimeout(() => document.getElementById(u.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 300);
  else window.scrollTo(0, 0);
}

/** رجوع: للشاشة اللي قبلها لو جينا منها، وإلا لـ fallback */
export function goBack(fallback = '/more') {
  if (depth() > 0) history.back();
  else navigate(fallback, true);
}

export function useRoute() {
  const [loc, setLoc] = useState({ path: location.pathname, search: location.search });
  useEffect(() => {
    const on = () => setLoc({ path: location.pathname, search: location.search });
    addEventListener('popstate', on);
    return () => removeEventListener('popstate', on);
  }, []);
  return loc;
}
