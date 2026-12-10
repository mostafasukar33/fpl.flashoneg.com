/** الوضع النهاري/الليلي. الاختيار الأول بيتعمل في public/theme.js قبل الرسم، وده للتغيير من الإعدادات. */
export type ThemeMode = 'auto' | 'light' | 'dark';

const KEY = 'theme';
const mq = window.matchMedia('(prefers-color-scheme: light)');

export function getTheme(): ThemeMode {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : 'auto';
  } catch {
    return 'auto';
  }
}

function apply(mode: ThemeMode) {
  const light = mode === 'light' || (mode === 'auto' && mq.matches);
  document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f2f4f7' : '#0a0e13');
  document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.setAttribute('content', light ? 'default' : 'black-translucent');
}

export function setTheme(mode: ThemeMode) {
  try {
    localStorage.setItem(KEY, mode);
  } catch {}
  apply(mode);
}

// لو على "تلقائي" والموبايل غيّر وضعه، نمشي معاه
mq.addEventListener('change', () => getTheme() === 'auto' && apply('auto'));
