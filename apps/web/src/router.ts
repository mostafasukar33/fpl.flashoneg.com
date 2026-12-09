import { useEffect, useState } from 'preact/hooks';

export function navigate(to: string, replace = false) {
  const u = new URL(to, location.origin);
  if (replace) history.replaceState(null, '', u.pathname + u.search + u.hash);
  else history.pushState(null, '', u.pathname + u.search + u.hash);
  dispatchEvent(new PopStateEvent('popstate'));
  if (u.hash) setTimeout(() => document.getElementById(u.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 300);
  else window.scrollTo(0, 0);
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
