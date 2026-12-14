import type { Me } from '@dnd/shared';

import {
  Award,
  ChevronRight,
  Download,
  Languages,
  Lock,
  LogOut,
  Mail,
  ScrollText,
  Settings,
  ShieldCheck,
  Sparkles,
  Tags,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';

import { useState } from 'react';

import { Link } from 'react-router';

import { useChangelog, useSignOut, useTerms } from '../api/hooks';

import { Avatar } from '../components/Avatar';

import { Credit } from '../components/Brand';

import { ChangelogDialog } from '../components/ChangelogDialog';

import { CONTACT_FORM_ENABLED, ContactDialog } from '../components/ContactDialog';

import { CreditsDialog } from '../components/CreditsDialog';

import { InstallDialog, runsInstalled } from '../components/InstallDialog';

import { PrivacyDialog } from '../components/PrivacyDialog';

import { TermsDialog } from '../components/TermsDialog';

import { TranslationsDialog } from '../components/TranslationsDialog';

import { Button, ErrorNote, Icon, cx } from '../components/ui';

import { useI18n } from '../i18n';

interface MenuEntry {
  icon: LucideIcon;
  title: string;
  hint: string;
  to?: string;
  onClick?: () => void;
}

interface MenuSection {
  title: string;
  entries: MenuEntry[];
  /** Listed only on phones; the desktop rail already shows these pages. */
  mobileOnly?: boolean;
}

/** The account's hub: every page and dialog about the account, grouped into cards by kind. */
export function MenuPage({ me }: { me: Me }) {
  const { t, errorText, locale } = useI18n();
  const signOut = useSignOut();
  const [installing, setInstalling] = useState(false);
  const [reading, setReading] = useState(false);
  const [readingNotes, setReadingNotes] = useState(false);
  const [open, setOpen] = useState<'credits' | 'contact' | 'privacy' | 'translations' | null>(null);
  const terms = useTerms(locale);
  const notes = useChangelog(locale);
  // Nothing to read while the administrator has not written the rules for this language.
  const hasTerms = Boolean(terms.data?.enabled && terms.data.html !== '');

  const sections: MenuSection[] = [
    {
      title: t('menu.section.account'),
      entries: [
        { icon: UserRound, title: t('nav.profile'), hint: t('menu.profile.hint'), to: '/menu/profile' },
        { icon: Settings, title: t('nav.settings'), hint: t('menu.settings.hint'), to: '/menu/settings/general' },
        { icon: Sparkles, title: t('ai.title'), hint: t('settings.ai.hint'), to: '/menu/settings/ai' },
        { icon: Tags, title: t('categories.label'), hint: t('menu.categories.hint'), to: '/menu/categories' },
      ],
    },
    {
      title: t('menu.section.app'),
      entries: [
        ...(hasTerms
          ? [{ icon: ScrollText, title: t('terms.title'), hint: t('menu.terms.hint'), onClick: () => setReading(true) }]
          : []),
        { icon: Sparkles, title: t('changelog.title'), hint: t('menu.changelog.hint', { version: notes.data?.latest ?? '' }), onClick: () => setReadingNotes(true) },
        { icon: Award, title: t('credits.title'), hint: t('menu.credits.hint'), onClick: () => setOpen('credits') },
        { icon: Lock, title: t('privacy.title'), hint: t('menu.privacy.hint'), onClick: () => setOpen('privacy') },
        { icon: Languages, title: t('translations.title'), hint: t('menu.translations.hint'), onClick: () => setOpen('translations') },
        ...(CONTACT_FORM_ENABLED
          ? [{ icon: Mail, title: t('contact.title'), hint: t('menu.contact.hint'), onClick: () => setOpen('contact') }]
          : []),
        ...(!runsInstalled()
          ? [{ icon: Download, title: t('install.button'), hint: t('install.hint'), onClick: () => setInstalling(true) }]
          : []),
      ],
    },
    ...(me.role === 'admin'
      ? [
          {
            title: t('menu.section.administration'),
            mobileOnly: true,
            entries: [
              { icon: ShieldCheck, title: t('menu.admin'), hint: t('menu.admin.hint'), to: '/admin' },
              { icon: Users, title: t('admin.users.title'), hint: t('admin.users.hint'), to: '/admin/users' },
              { icon: ScrollText, title: t('admin.rules.title'), hint: t('admin.terms.hint'), to: '/admin/rules' },
              { icon: Download, title: t('admin.sources.title'), hint: t('admin.plugins.hint'), to: '/admin/sources' },
            ],
          } as MenuSection,
        ]
      : []),
  ];

  return (
    <div className="mx-auto flex w-full max-w-[560px] animate-enter flex-col gap-6 px-4 pb-10 pt-6 md:px-8 md:pt-8">
      <h1 className="sr-only">{t('menu.title')}</h1>

      <section className="flex flex-col items-center gap-4 rounded-[20px] border border-line bg-card px-6 pb-8 pt-10 text-center">
        <Avatar name={me.name} url={me.avatarUrl} className="size-24 text-[32px] leading-10 text-ink" />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[13px] leading-5 text-ink-3">{t('profile.label')}</span>
          <span className="truncate text-[24px] leading-8 font-medium">{me.name}</span>
          <span className="truncate text-[14px] leading-5 text-ink-2">{me.email}</span>
        </div>
      </section>

      {sections.map((section) => (
        <section key={section.title} className={cx('flex flex-col gap-2', section.mobileOnly && 'lg:hidden')}>
          <h2 className="px-1 text-[13px] leading-5 text-ink-3">{section.title}</h2>
          <ul className="flex flex-col overflow-hidden rounded-[16px] border border-line bg-card">
            {section.entries.map((entry) => (
              <Row key={entry.title} {...entry} />
            ))}
          </ul>
        </section>
      ))}

      {signOut.error && <ErrorNote>{errorText(signOut.error)}</ErrorNote>}
      <Button
        icon={LogOut}
        busy={signOut.isPending}
        onClick={() => signOut.mutate()}
        className="w-full text-danger"
      >
        {t('settings.signOut')}
      </Button>

      {/* From the width where the navigation rail shows its own credit. */}
      <Credit className="items-center text-center lg:hidden" />

      {installing && <InstallDialog onClose={() => setInstalling(false)} />}
      {reading && (
        <TermsDialog mode={{ kind: 'read' }} updating={false} onClose={() => setReading(false)} />
      )}
      {readingNotes && <ChangelogDialog onClose={() => setReadingNotes(false)} />}
      {open === 'credits' && <CreditsDialog onClose={() => setOpen(null)} />}
      {open === 'privacy' && <PrivacyDialog onClose={() => setOpen(null)} />}
      {open === 'translations' && <TranslationsDialog onClose={() => setOpen(null)} />}
      {open === 'contact' && <ContactDialog me={me} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** A big row of a menu card: a link to a page, or a button that opens something. */
function Row({ icon, title, hint, to, onClick }: MenuEntry) {
  const className =
    'flex min-h-18 w-full items-center gap-4 px-5 py-3 text-left transition-colors duration-150 hover:bg-raised/60';
  const body = (
    <>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] border border-line bg-raised text-ink-2">
        <Icon icon={icon} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] leading-6 font-medium">{title}</span>
        <span className="truncate text-[13px] leading-5 text-ink-3">{hint}</span>
      </span>
      <Icon icon={ChevronRight} className="text-ink-3" />
    </>
  );
  return (
    <li className="border-t border-line first:border-t-0">
      {to ? (
        <Link to={to} className={className}>
          {body}
        </Link>
      ) : (
        <button type="button" onClick={onClick} className={className}>
          {body}
        </button>
      )}
    </li>
  );
}
