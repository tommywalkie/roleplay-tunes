import type { Limits, Me } from '@dnd/shared';

import { ChevronRight } from 'lucide-react';

import { useState } from 'react';

import { useAdminSettings, useAdminUsers, type AdminUser } from '../api/admin';

import { matches, NoMatch, Page, Pagination, QueryGate, usePages } from '../components/Page';

import { cx, Icon, SearchField } from '../components/ui';

import { UserDialog } from '../editors/UserDialog';

import { useI18n } from '../i18n';

/** Rows of the users list per page: each one is tall. */
const USERS_PER_PAGE = 8;

function UserRow({
  user,
  defaults,
  isSelf,
  onOpen,
}: {
  user: AdminUser;
  defaults: Limits;
  isSelf: boolean;
  onOpen: () => void;
}) {
  const { t, tn, bytes, locale } = useI18n();
  const limit = user.limitStorageBytes ?? defaults.storageBytes;
  const facts = [
    t(user.role === 'admin' ? 'settings.role.admin' : 'settings.role.user'),
    user.banned ? t('admin.user.disabled') : null,
    user.lastActiveAt
      ? t('admin.user.lastActive', {
          date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
            new Date(user.lastActiveAt),
          ),
        })
      : t('admin.user.noActivity'),
  ].filter(Boolean);

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-16 w-full items-center gap-4 rounded-[10px] px-3 py-2 text-left transition-colors duration-150 hover:bg-raised"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline gap-2">
            <span className={cx('truncate text-[15px] leading-5 font-medium', user.banned && 'text-ink-3')}>
              {user.name}
            </span>
            {isSelf && <span className="shrink-0 text-[12px] leading-4 text-ink-3">{t('admin.user.you')}</span>}
          </span>
          <span className="truncate text-[13px] leading-5 text-ink-2">{user.email}</span>
          <span className="truncate text-[12px] leading-4 text-ink-3">{facts.join(' ')}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <span className="text-[14px] leading-5 tabular-nums">
            {bytes(user.usage.storageBytes)} / {bytes(limit)}
          </span>
          <span className="hidden text-[12px] leading-4 text-ink-3 tabular-nums sm:block">
            {tn('count.sounds', user.usage.sounds)} {tn('count.mixes', user.usage.mixes)}{' '}
            {tn('count.scenes', user.usage.scenes)}
          </span>
        </span>
        <Icon icon={ChevronRight} className="text-ink-3" />
      </button>
    </li>
  );
}

/** The admin's users page: every account with search and per-user actions, and contact messages. */
export function AdminUsersPage({ me }: { me: Me }) {
  const { t } = useI18n();
  const settings = useAdminSettings();
  const users = useAdminUsers();
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const all = users.data ?? [];
  const found = all.filter((u) => matches(`${u.name} ${u.email}`, query));
  const pages = usePages(found, query, USERS_PER_PAGE);
  const opened = all.find((u) => u.id === openId);

  return (
    <Page title={t('admin.users.title')} parent={{ label: t('nav.admin'), to: '/admin' }}>
      <QueryGate
        loading={settings.isLoading || users.isLoading}
        error={settings.error ?? users.error}
        onRetry={() => {
          void settings.refetch();
          void users.refetch();
        }}
      >
        {settings.data && (
          <div className="flex max-w-[960px] flex-col gap-4">
            <section className="flex flex-col gap-3 rounded-[16px] border border-line bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 className="flex items-baseline gap-2 text-[13px] leading-5 text-ink-2">
                    {t('admin.users')}
                    <span className="font-mono text-[12px] text-ink-3 tabular-nums">{all.length}</span>
                  </h2>
                  <p className="text-[13px] leading-5 text-ink-3">{t('admin.users.hint')}</p>
                </div>
                <SearchField
                  value={query}
                  onChange={setQuery}
                  label={t('common.search')}
                  className="w-full sm:w-[280px]"
                />
              </div>
              {found.length === 0 ? (
                <NoMatch query={query.trim()} />
              ) : (
                <ul aria-label={t('admin.users')} className={cx('-mx-3 flex flex-col gap-0.5', pages.motion)}>
                  {pages.shown.map((user) => (
                    <UserRow
                      key={user.id}
                      user={user}
                      defaults={settings.data.defaults}
                      isSelf={user.id === me.id}
                      onOpen={() => setOpenId(user.id)}
                    />
                  ))}
                </ul>
              )}
              <Pagination pages={pages} className="self-center" />
            </section>
          </div>
        )}
      </QueryGate>

      {opened && settings.data && (
        <UserDialog
          key={opened.id}
          user={opened}
          defaults={settings.data.defaults}
          isSelf={opened.id === me.id}
          onClose={() => setOpenId(null)}
        />
      )}

    </Page>
  );
}
