import type { Me } from '@dnd/shared';

import { ChevronRight, Download, ScrollText, Users, type LucideIcon } from 'lucide-react';

import { Link } from 'react-router';

import { useAdminSettings, useAdminUsage, type DiskSplit, useSetSignups } from '../api/admin';

import { Page, QueryGate } from '../components/Page';

import { ErrorNote, Icon, Segmented, cx } from '../components/ui';

import { useI18n } from '../i18n';

import type { MessageKey } from '../i18n/translations/en';

import { type ReactNode } from 'react';

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-[13px] leading-5 text-ink-2">{title}</h2>
        {hint && <p className="text-[13px] leading-5 text-ink-3">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const DISK_PARTS: { key: 'audioBytes' | 'imageBytes' | 'databaseBytes' | 'freeBytes'; label: MessageKey; tone: string }[] = [
  { key: 'audioBytes', label: 'admin.disk.audio', tone: 'bg-ink' },
  { key: 'imageBytes', label: 'admin.disk.images', tone: 'bg-ink-2' },
  { key: 'databaseBytes', label: 'admin.disk.database', tone: 'bg-ink-3' },
  { key: 'freeBytes', label: 'admin.disk.free', tone: 'bg-line-strong' },
];

/** The server's disk as one stacked bar: what the app stores, and what is left. */
function DiskCard({ disk }: { disk: DiskSplit }) {
  const { t, bytes } = useI18n();
  const used = disk.audioBytes + disk.imageBytes + disk.databaseBytes;
  const total = used + disk.freeBytes;
  return (
    <Card title={t('admin.disk')}>
      <div className="flex items-baseline justify-between gap-4">
        <span className="font-mono text-[28px] leading-8 font-medium tabular-nums">{bytes(used)}</span>
        <span className="text-[13px] leading-5 text-ink-3 tabular-nums">
          {t('storage.left', { left: bytes(disk.freeBytes) })}
        </span>
      </div>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-sm" aria-hidden>
        {DISK_PARTS.map(({ key, tone }) =>
          disk[key] > 0 ? (
            <span
              key={key}
              className={cx('h-full min-w-1', tone)}
              style={{ flexGrow: total > 0 ? disk[key] / total : 0, flexBasis: 0 }}
            />
          ) : null,
        )}
      </div>
      <dl className="flex flex-col gap-2">
        {DISK_PARTS.map(({ key, label, tone }) => (
          <div
            key={key}
            className="flex min-h-9 items-center gap-3 border-t border-line pt-2 first:border-t-0 first:pt-0"
          >
            <span className={cx('size-2 shrink-0 rounded-full', tone)} aria-hidden />
            <dt className="flex-1 text-[14px] leading-5 text-ink-2">{t(label)}</dt>
            <dd className="text-[14px] leading-5 tabular-nums">{bytes(disk[key])}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function SignupsCard({ open }: { open: boolean }) {
  const { t, errorText } = useI18n();
  const setSignups = useSetSignups();
  // Show the choice at once; the query catches up after the request.
  const shown = setSignups.isPending ? setSignups.variables : open;
  return (
    <Card title={t('admin.signups')} hint={t('admin.signups.hint')}>
      {setSignups.error && <ErrorNote>{errorText(setSignups.error)}</ErrorNote>}
      <Segmented
        label={t('admin.signups')}
        value={shown ? 'open' : 'closed'}
        onChange={(v) => setSignups.mutate(v === 'open')}
        options={[
          { value: 'open', label: t('admin.signups.open') },
          { value: 'closed', label: t('admin.signups.closed') },
        ]}
      />
    </Card>
  );
}

/** A row of the admin subpages card: a link to one admin page. */
function AdminRow({ icon, title, hint, to }: { icon: LucideIcon; title: string; hint: string; to: string }) {
  return (
    <li className="border-t border-line first:border-t-0">
      <Link
        to={to}
        className="flex min-h-18 w-full items-center gap-4 px-5 py-3 text-left transition-colors duration-150 hover:bg-raised/60"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] border border-line bg-raised text-ink-2">
          <Icon icon={icon} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] leading-6 font-medium">{title}</span>
          <span className="truncate text-[13px] leading-5 text-ink-3">{hint}</span>
        </span>
        <Icon icon={ChevronRight} className="text-ink-3" />
      </Link>
    </li>
  );
}

/**
 * The admin overview: server disk and sign-ups stacked on top, then every admin
 * subpage listed like the Menu's own entries.
 */
export function AdminPage({}: { me: Me }) {
  const { t } = useI18n();
  const settings = useAdminSettings();
  const usage = useAdminUsage();

  const pages = [
    { icon: Users, title: t('admin.users.title'), hint: t('admin.users.hint'), to: '/admin/users' },
    { icon: ScrollText, title: t('admin.rules.title'), hint: t('admin.terms.hint'), to: '/admin/rules' },
    { icon: Download, title: t('admin.sources.title'), hint: t('admin.plugins.hint'), to: '/admin/sources' },
  ];

  return (
    <Page title={t('admin.title')}>
      <div className="mx-auto flex w-full max-w-140 animate-enter flex-col gap-6 px-4 pb-10 pt-6 md:px-8 md:pt-8">
        <QueryGate
          loading={settings.isLoading || usage.isLoading}
          error={settings.error ?? usage.error}
          onRetry={() => {
            void settings.refetch();
            void usage.refetch();
          }}
        >
          {settings.data && usage.data && (
            <div className="flex flex-col gap-4">
              <DiskCard disk={usage.data.current} />
              <SignupsCard open={settings.data.signupsOpen} />
            </div>
          )}
        </QueryGate>
        <section className="flex flex-col gap-2">
          <h2 className="px-1 text-[13px] leading-5 text-ink-3">{t('menu.section.administration')}</h2>
          <ul className="flex flex-col overflow-hidden rounded-2xl border border-line bg-card">
            {pages.map((page) => (
              <AdminRow key={page.to} {...page} />
            ))}
          </ul>
        </section>
      </div>
    </Page>
  );
}
