import { useEffect, useState } from 'preact/hooks';
import { api, cachedGet, type Cached } from '../api';
import { navigate } from '../router';
import type { InboxItem } from '../types';
import { ago, Badge, Btn, Card, cairo, Empty, ErrorBox, HeaderBtn, Icon, IconTile, Page, PageHeader, Skeleton, Updated, type IconName, type Tone } from '../ui';

const TYPE: Record<string, [string, IconName, Tone]> = {
  deadline24: ['الديدلاين', 'clock', 'warn'],
  deadline2: ['الديدلاين', 'clock', 'bad'],
  injury: ['إصابة / حالة', 'cross', 'bad'],
  price: ['الأسعار', 'pound', 'cyan'],
  risk: ['إيقاف / غياب', 'ban', 'warn'],
  report: ['تقرير الجولة', 'chart', 'brand'],
  system: ['النظام', 'server', 'mute'],
  test: ['تجربة', 'bell', 'info'],
};

/** الأيقونة اللي على الشمال بتقول النوع، فبنشيل الإيموجي اللي في أول العنوان */
const clean = (t: string) => t.replace(/^[^\p{L}\p{N}]+/u, '');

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
      .catch(() => setErr('حصلت مشكلة في تحميل الإشعارات'));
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
  const unread = items.filter((i) => !i.read).length;
  return (
    <Page>
      <PageHeader
        title="الإشعارات"
        sub={res ? (unread ? `${unread} مش مقري` : 'كله مقري') : undefined}
        back
        actions={
          unread > 0 && (
            <HeaderBtn icon="check" onClick={markAll}>
              علّم الكل مقري
            </HeaderBtn>
          )
        }
      />
      {err && <ErrorBox>{err}</ErrorBox>}
      {!res && !err && (
        <>
          <Skeleton />
          <Skeleton />
        </>
      )}
      {res && !items.length && (
        <Card>
          <Empty icon="bell" title="لسه مفيش إشعارات" sub="أول تذكير هيوصلك قبل الديدلاين بـ 24 ساعة." />
          <Btn kind="ghost" icon="send" class="w-full" onClick={() => navigate('/settings')}>
            جرّب إشعار من الإعدادات
          </Btn>
        </Card>
      )}
      {items.length > 0 && (
        <Card flush>
          <ul class="divide-y divide-line">
            {items.map((i) => {
              const [label, icon, tone] = TYPE[i.type] ?? [i.type, 'bell' as IconName, 'mute' as Tone];
              const isOpen = open === i.id;
              return (
                <li key={i.id} id={`n${i.id}`} class={`scroll-mt-24 ${p.focus === i.id ? 'bg-brand2/6' : !i.read ? 'bg-brand/5' : ''}`}>
                  <button type="button" onClick={() => toggle(i)} aria-expanded={isOpen} class="row-press flex w-full items-start gap-3 px-4 py-3 text-start">
                    <IconTile icon={icon} tone={tone} class="mt-0.5" />
                    <span class="min-w-0 flex-1">
                      <span class="flex items-center gap-2 text-xs text-mute">
                        <span>{label}</span>
                        <span class="text-faint">·</span>
                        <span title={cairo(i.created_at)}>{ago(i.created_at)}</span>
                        {!i.read && <span class="ms-auto h-2 w-2 shrink-0 rounded-full bg-brand" aria-label="جديد" />}
                      </span>
                      <span class={`mt-0.5 block leading-snug ${i.read ? 'font-medium' : 'font-bold'}`}>
                        <bdi>{clean(i.title)}</bdi>
                      </span>
                      <span class={`mt-0.5 whitespace-pre-line text-sm text-mute ${isOpen ? 'block' : 'line-clamp-3'}`}>
                        <bdi>{i.body}</bdi>
                      </span>
                      {isOpen && i.detail && (
                        <span class="fade-in mt-2 block whitespace-pre-line rounded-xl bg-card2 p-3 text-sm leading-6 text-ink">
                          <bdi>{i.detail}</bdi>
                        </span>
                      )}
                      {isOpen && (
                        <span class="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-mute">
                          <span>{cairo(i.created_at)}</span>
                          <Badge tone={i.pushed ? 'brand' : 'mute'}>
                            <Icon name={i.pushed ? 'bell' : 'ban'} class="h-3.5 w-3.5" />
                            {i.pushed ? 'وصل كإشعار' : 'في الصندوق بس'}
                          </Badge>
                        </span>
                      )}
                      {isOpen && !i.pushed && <span class="mt-1 block text-xs text-faint">ساعات الهدوء أو الإشعارات مقفولة</span>}
                    </span>
                    <Icon name="down" class={`mt-1 h-4 w-4 shrink-0 text-faint transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {res && <Updated at={res.at} offline={res.offline} />}
    </Page>
  );
}
