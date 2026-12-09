import { useEffect, useState } from 'preact/hooks';
import { api, cachedGet, type Cached } from '../api';
import { navigate } from '../router';
import type { InboxItem } from '../types';
import { ago, Btn, cairo, ErrorBox, Skeleton, Updated } from '../ui';

const TYPE_LABEL: Record<string, string> = {
  deadline24: 'الديدلاين',
  deadline2: 'الديدلاين',
  injury: 'إصابة / حالة',
  price: 'الأسعار',
  risk: 'إيقاف / غياب',
  report: 'تقرير الجولة',
  system: 'النظام',
  test: 'تجربة',
};

export function Inbox(p: { focus: number | null; onRead: (n: number) => void }) {
  const [res, setRes] = useState<Cached<{ items: InboxItem[]; unread: number }> | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<number | null>(p.focus);

  useEffect(() => {
    cachedGet<{ items: InboxItem[]; unread: number }>('/api/inbox')
      .then((r) => {
        setRes(r);
        p.onRead(r.data.unread);
        if (p.focus) setTimeout(() => document.getElementById(`n${p.focus}`)?.scrollIntoView({ block: 'center' }), 100);
      })
      .catch(() => setErr('مش قادر أجيب الإشعارات دلوقتي'));
  }, []);

  async function markAll() {
    const r = await api<{ unread: number }>('POST', '/api/inbox/read', { all: true });
    p.onRead(r.unread);
    setRes((x) => x && { ...x, data: { items: x.data.items.map((i) => ({ ...i, read: 1 })), unread: 0 } });
  }

  async function toggle(i: InboxItem) {
    setOpen(open === i.id ? null : i.id);
    if (!i.read) {
      const r = await api<{ unread: number }>('POST', '/api/inbox/read', { ids: [i.id] }).catch(() => null);
      if (r) p.onRead(r.unread);
      setRes((x) => x && { ...x, data: { ...x.data, items: x.data.items.map((y) => (y.id === i.id ? { ...y, read: 1 } : y)) } });
    }
  }

  const items = res?.data.items ?? [];
  return (
    <main class="pt-safe space-y-3 px-4">
      <header class="mt-2 flex items-center justify-between">
        <h1 class="text-lg font-bold">الإشعارات</h1>
        {items.some((i) => !i.read) && (
          <Btn kind="ghost" class="text-sm" onClick={markAll}>
            علّم الكل مقري
          </Btn>
        )}
      </header>
      {err && <ErrorBox>{err}</ErrorBox>}
      {!res && !err && (
        <>
          <Skeleton />
          <Skeleton />
        </>
      )}
      {res && !items.length && (
        <div class="rounded-2xl border border-line bg-card p-6 text-center text-sm text-mute">
          لسه مفيش إشعارات. أول تذكير هيوصلك قبل الديدلاين بـ 24 ساعة.
          <div class="mt-3">
            <Btn kind="ghost" onClick={() => navigate('/settings')}>
              جرّب إشعار من الإعدادات
            </Btn>
          </div>
        </div>
      )}
      <ul class="space-y-2">
        {items.map((i) => (
          <li key={i.id} id={`n${i.id}`}>
            <button
              onClick={() => toggle(i)}
              class={`w-full rounded-2xl border p-3 text-start transition ${i.read ? 'border-line bg-card' : 'border-brand/40 bg-brand/5'} ${p.focus === i.id ? 'ring-2 ring-brand2' : ''}`}
            >
              <div class="flex items-center justify-between gap-2 text-[11px] text-mute">
                <span class="rounded-full bg-card2 px-2 py-0.5">{TYPE_LABEL[i.type] ?? i.type}</span>
                <span title={cairo(i.created_at)}>{ago(i.created_at)}</span>
              </div>
              <div class="mt-1.5 font-semibold">
                {!i.read && <span class="me-1.5 inline-block h-2 w-2 rounded-full bg-brand align-middle" />}
                <bdi>{i.title}</bdi>
              </div>
              <div class="mt-1 whitespace-pre-line text-sm text-mute">
                <bdi>{i.body}</bdi>
              </div>
              {open === i.id && i.detail && (
                <div class="mt-2 whitespace-pre-line border-t border-line pt-2 text-sm leading-6">
                  <bdi>{i.detail}</bdi>
                </div>
              )}
              {open === i.id && (
                <div class="mt-2 text-[11px] text-mute">
                  {cairo(i.created_at)} · {i.pushed ? 'وصل كإشعار' : 'في الصندوق بس (ساعات الهدوء أو الإشعارات مقفولة)'}
                </div>
              )}
            </button>
          </li>
        ))}
      </ul>
      {res && <Updated at={res.at} offline={res.offline} />}
    </main>
  );
}
