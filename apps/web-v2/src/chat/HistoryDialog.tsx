import type { SavedThread, ThreadSummary } from '@dnd/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { MessageSquare, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { Dialog } from '../components/Dialog';
import { QueryGate } from '../components/Page';
import { Button, ErrorNote, Icon, IconButton, SearchField } from '../components/ui';
import { useI18n } from '../i18n';

const path = '/api/ai/threads';
export function HistoryDialog({
  userId,
  threadId,
  close,
  open,
}: {
  userId: string;
  threadId: string;
  close: () => void;
  open: (thread?: SavedThread) => void;
}) {
  const { t, locale, errorText } = useI18n();
  const [confirm, setConfirm] = useState<ThreadSummary | 'all' | null>(null);
  const [search, setSearch] = useState('');
  const [q, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 200);
    return () => clearTimeout(timer);
  }, [search]);
  const list = useQuery({
    queryKey: ['assistant-history', userId, q],
    gcTime: 0,
    refetchOnMount: 'always',
    queryFn: ({ signal }) =>
      api<{ threads: ThreadSummary[] }>(`${path}?q=${encodeURIComponent(q)}`, { signal }),
  });
  const read = useMutation({ mutationFn: (id: string) => api<SavedThread>(`${path}/${id}`) });
  const clear = useMutation({
    mutationFn: (target: ThreadSummary | 'all') =>
      api(target === 'all' ? path : `${path}/${target.id}`, { method: 'DELETE' }),
    onSuccess: async (_, target) => {
      if (target === 'all' || target.id === threadId) {
        open();
        return;
      }
      await list.refetch();
      setConfirm(null);
    },
  });
  const busy = read.isPending || clear.isPending;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Dialog
      title={t('chat.history')}
      fixedHeight
      onClose={close}
      dismissible={!busy}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            icon={Trash2}
            disabled={busy || (!q && !list.data?.threads.length)}
            onClick={() => {
              clear.reset();
              setConfirm('all');
            }}
          >
            {t('chat.clearAll')}
          </Button>
          <Button icon={Plus} disabled={busy} onClick={() => open()}>
            {t('chat.new')}
          </Button>
        </div>
      }
    >
      <div className="flex h-full flex-col gap-3">
        <SearchField label={t('chat.search')} value={search} onChange={setSearch} />
        {read.error && <ErrorNote>{errorText(read.error)}</ErrorNote>}
        <QueryGate loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
          <ul className="scroll-quiet min-h-0 overflow-y-auto">
            {list.data?.threads.map((row) => (
              <li key={row.id} className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => read.mutate(row.id, { onSuccess: open })}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-[12px] p-3 text-left hover:bg-raised disabled:opacity-60"
                >
                  <Icon icon={MessageSquare} className="size-4 shrink-0 text-ink-2" />
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="truncate text-[15px] font-medium">{row.title}</span>
                    <time
                      className="text-[13px] text-ink-2"
                      dateTime={new Date(row.updatedAt).toISOString()}
                    >
                      {date.format(row.updatedAt)}
                    </time>
                  </span>
                </button>
                <IconButton
                  icon={Trash2}
                  label={t('common.removeItem', { name: row.title })}
                  disabled={busy}
                  onClick={() => {
                    clear.reset();
                    setConfirm(row);
                  }}
                />
              </li>
            ))}
            {!list.data?.threads.length && (
              <li className="py-6 text-center text-[14px] text-ink-2">
                {q ? t('common.noMatch', { query: q }) : t('chat.noHistory')}
              </li>
            )}
          </ul>
        </QueryGate>
      </div>
      {confirm && (
        <Dialog
          title={t(confirm === 'all' ? 'chat.clearAll' : 'common.delete')}
          onClose={() => setConfirm(null)}
          dismissible={!busy}
          footer={
            <div className="flex w-full flex-wrap justify-end gap-2">
              <Button disabled={busy} onClick={() => setConfirm(null)}>
                {t('common.cancel')}
              </Button>
              <Button variant="danger" busy={busy} onClick={() => clear.mutate(confirm)}>
                {t(confirm === 'all' ? 'chat.clearAll' : 'common.delete')}
              </Button>
            </div>
          }
        >
          {confirm !== 'all' && <p className="break-words font-medium">{confirm.title}</p>}
          <p className="text-[14px] leading-6">
            {t(confirm === 'all' ? 'chat.clearConfirm' : 'common.confirmDelete')}
          </p>
          {clear.error && <ErrorNote>{errorText(clear.error)}</ErrorNote>}
        </Dialog>
      )}
    </Dialog>
  );
}
