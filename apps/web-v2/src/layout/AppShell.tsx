import type { Me, Sound } from '@dnd/shared';
import {
  ChevronDown,
  Compass,
  Download,
  LibraryBig,
  Map as MapIcon,
  Menu as MenuIcon,
  ScrollText,
  Settings,
  ShieldCheck,
  Tags,
  Sparkles,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import {
  useAcceptTerms,
  useDiscoverCatalog,
  useMixes,
  useScenes,
  useSignOut,
  useSounds,
  useTerms,
} from '../api/hooks';
import { termsAwait } from '@dnd/shared';
import { MixEditor, type ItemDraft } from '../editors/MixEditor';
import { PlayerProvider, usePlayer } from '../audio/player';
import { PreviewProvider } from '../audio/previews';
import { Credit, Mark, Wordmark } from '../components/Brand';
import { StorageMeter } from '../components/StorageMeter';
import { TermsDialog } from '../components/TermsDialog';
import { ChangelogDialog } from '../components/ChangelogDialog';
import { cx, Icon } from '../components/ui';
import { useI18n } from '../i18n';
import type { MessageKey } from '../i18n/translations/en';
import { PlayerPanel } from '../player/PlayerPanel';

interface NavItem {
  to: string;
  label: MessageKey;
  /** The phone tab bar's label: a short variant, since space there is tight. */
  mobileLabel?: MessageKey;
  icon: LucideIcon;
  /** Other addresses under which this item shows as the current one. */
  also?: string[];
  /** Pages listed under this group in the desktop rail. */
  children?: NavItem[];
}

/**
 * The tab bar on phones: four places. The Menu tab gathers everything about the account:
 * Profile, Settings, Admin and the rest. The user's own sounds and mixes are the Library;
 * what everyone shares, and the sources, are Discover.
 */
const TABS: NavItem[] = [
  { to: '/scenes', label: 'nav.scenes', mobileLabel: 'nav.scenes.mobile', icon: MapIcon },
  { to: '/library', label: 'nav.library', mobileLabel: 'nav.library.mobile', icon: LibraryBig },
  { to: '/discover', label: 'nav.discover', mobileLabel: 'nav.discover.mobile', icon: Compass },
  {
    to: '/menu',
    label: 'nav.menu',
    mobileLabel: 'nav.menu.mobile',
    icon: MenuIcon,
    also: ['/admin'],
  },
];
/** The AI chat tab, shown only when the user has enabled AI. */
const AI_TAB: NavItem = {
  to: '/assistant',
  label: 'nav.ai',
  mobileLabel: 'nav.ai.mobile',
  icon: Sparkles,
};
/** The pages listed under the Menu group in the desktop rail. */
const MENU_CHILDREN: NavItem[] = [
  { to: '/menu/profile', label: 'nav.profile', icon: UserRound },
  { to: '/menu/settings/general', label: 'nav.settings', icon: Settings },
  { to: '/menu/settings/ai', label: 'ai.title', icon: Sparkles },
  { to: '/menu/categories', label: 'categories.label', icon: Tags },
];
/** The Admin group in the desktop rail appears for administrators. */
const ADMIN_NAV: NavItem = {
  to: '/admin',
  label: 'nav.admin',
  icon: ShieldCheck,
  children: [
    { to: '/admin/users', label: 'admin.users.title', icon: Users },
    { to: '/admin/rules', label: 'admin.rules.title', icon: ScrollText },
    { to: '/admin/sources', label: 'admin.sources.title', icon: Download },
  ],
};

/** Sounds the player can play: the user's own and added ones, and the public ones to preview. */
/** Discover's previews, at the player's master volume. */
function PlayerPreviews({ children }: { children: ReactNode }) {
  const { snapshot } = usePlayer();
  return <PreviewProvider masterVolume={snapshot.masterVolume}>{children}</PreviewProvider>;
}

function playableSounds(own: Sound[], shared: Sound[]): Sound[] {
  const ids = new Set(own.map((s) => s.id));
  return [...own, ...shared.filter((s) => !ids.has(s.id))];
}

/** Small gradient tag marking the Assistant entry. */
function AiBadge({ className }: { className?: string }) {
  return (
    <span
      className={cx(
        'shrink-0 rounded-[4px] bg-gradient-to-br from-fuchsia-400 to-indigo-500 px-1 py-px text-[9px] font-medium leading-3 text-white',
        className,
      )}
    >
      AI
    </span>
  );
}

function railLinkClass(isActive: boolean) {
  return cx(
    'flex h-11 items-center gap-3 rounded-[10px] text-[15px] leading-5 lg:justify-start lg:px-3',
    'transition-[background-color,color] duration-150',
    isActive
      ? 'bg-raised text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]'
      : 'text-ink-2 hover:bg-raised/60 hover:text-ink',
  );
}

/**
 * One rail entry: a plain link, or a collapsible group whose child pages expand
 * underneath. A group stays open while one of its pages is the current one.
 */
function RailItem({ item, pathname }: { item: NavItem; pathname: string }) {
  const { t } = useI18n();
  const childActive = item.children?.some((child) => pathname.startsWith(child.to)) ?? false;
  const [open, setOpen] = useState(false);
  const expanded = open || childActive;
  if (!item.children) {
    return (
      <li>
        <NavLink to={item.to} title={t(item.label)} className={({ isActive }) => railLinkClass(isActive)}>
          <Icon icon={item.icon} />
          <span className="flex min-w-0 items-center gap-2">
            <span className="sr-only lg:not-sr-only">{t(item.label)}</span>
            {item.label === 'nav.ai' && <AiBadge className="px-1.5 py-0.5 text-[10px] leading-3.5" />}
          </span>
        </NavLink>
      </li>
    );
  }
  return (
    <li>
      <NavLink
        to={item.to}
        title={t(item.label)}
        aria-expanded={item.children ? expanded : undefined}
        onClick={() => setOpen(true)}
        className={({ isActive }) => railLinkClass(isActive)}
      >
        <Icon icon={item.icon} />
        <span className="sr-only lg:not-sr-only">{t(item.label)}</span>
        <span
          role="button"
          tabIndex={-1}
          aria-hidden
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen((value) => !value);
          }}
          className="ml-auto flex shrink-0 items-center"
        >
          <Icon
            icon={ChevronDown}
            className={cx('transition-transform duration-150', expanded && 'rotate-180')}
          />
        </span>
      </NavLink>
      {expanded && (
        <ul className="ml-4 my-2 flex flex-col gap-2 pl-1">
          {item.children.map((child) => (
            <li key={child.to}>
              <NavLink
                to={child.to}
                end
                title={t(child.label)}
                className={({ isActive }) =>
                  cx(
                    'flex h-9 items-center gap-3 rounded-[10px] px-3 text-[14px] leading-5',
                    'transition-[background-color,color] duration-150',
                    isActive ? 'bg-raised text-ink' : 'text-ink-2 hover:bg-raised/60 hover:text-ink',
                  )
                }
              >
                <Icon icon={child.icon} />
                <span className="sr-only lg:not-sr-only">{t(child.label)}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The signed-in frame: navigation, the page, and the player, which is always on screen.
 * Phones get a tab bar with the player docked above it; wider screens get a navigation
 * rail on the left and the player as a column on the right.
 */
export function AppShell({ me }: { me: Me }) {
  const { t, locale, errorText } = useI18n();
  const { pathname } = useLocation();
  const own = useSounds().data;
  const shared = useDiscoverCatalog().data?.sounds;
  const sounds = useMemo(() => playableSounds(own ?? [], shared ?? []), [own, shared]);
  const scenes = useScenes().data;
  const mixes = useMixes().data;
  const terms = useTerms(locale);
  const accept = useAcceptTerms();
  const signOut = useSignOut();
  // The rules an administrator changed since this user accepted them, or never did.
  const pending = terms.data ? termsAwait(terms.data, me.termsAcceptedAt) : false;
  // Release notes newer than the last ones this user saw, after the rules: only once the
  // rules are known (loaded, or failed to load) and none await, or the notes would open
  // for a moment and give way to the rules. Closed once, they stay closed for this visit
  // even before the server has recorded it.
  const [notesClosed, setNotesClosed] = useState(false);
  const rulesSettled = terms.isSuccess || terms.isError;
  const showNotes = rulesSettled && !pending && !notesClosed && me.changelogUnseen;
  // A mix holds the user's own and added sounds only: a public sound played as a preview
  // has to be added first.
  const ownIds = useMemo(() => new Set((own ?? []).map((s) => s.id)), [own]);
  const [newMixItems, setNewMixItems] = useState<ItemDraft[] | null>(null);
  const tabs = me.aiEnabled
    ? [...TABS.slice(0, -1), AI_TAB, TABS[TABS.length - 1]]
    : TABS;
  const rail: NavItem[] = [
    ...tabs.slice(0, -1).map((item) => ({ ...item, also: undefined })),
    { ...tabs[tabs.length - 1], also: undefined, children: MENU_CHILDREN },
    ...(me.role === 'admin' ? [ADMIN_NAV] : []),
  ];
  const isCurrent = (item: NavItem, active: boolean) =>
    active || (item.also?.some((path) => pathname.startsWith(path)) ?? false);

  return (
    <PlayerProvider sounds={sounds} mixes={mixes}>
      <PlayerPreviews>
      {/* Phones and tablets: tab bar and docked player. Desktop: rail and player column. */}
      <div className="grid h-full grid-cols-1 lg:grid-cols-[232px_minmax(0,1fr)_344px]">
        <nav
          aria-label={t('app.name')}
          className="relative z-10 hidden flex-col border-r border-line bg-deep lg:flex"
        >
          <div className="flex h-20 items-center justify-center gap-3 px-5 lg:justify-start">
            <Mark />
            <span className="hidden lg:block">
              <Wordmark name={t('app.name')} />
            </span>
          </div>
          <ul className="flex flex-col gap-1 px-3">
            {rail.map((item) => (
              <RailItem key={item.to} item={item} pathname={pathname} />
            ))}
          </ul>
          <div className="mt-auto hidden px-5 pb-6 lg:block">
            <NavLink to="/menu/settings/storage" className="block rounded-[10px]" aria-label={t('settings.storage')}>
              <StorageMeter me={me} compact />
            </NavLink>
            <hr className="my-5 border-line" />
            <Credit className='gap-2.5 items-center text-center' />
          </div>
        </nav>

        {/* Its own stacking context: nothing in a page can paint over the player or the tab bar. */}
        <main className="scroll-quiet relative z-0 min-w-0 overflow-y-auto pb-[calc(120px+var(--safe-bottom))] lg:pb-[68px]">
          <Outlet />
        </main>

        <PlayerPanel sounds={sounds} mixes={mixes} onSaveAsMix={setNewMixItems} />
        {newMixItems && (
          <MixEditor
            mix={null}
            sounds={own ?? []}
            scenes={scenes ?? []}
            me={me}
            initialItems={newMixItems.filter((item) => ownIds.has(item.soundId))}
            mixes={mixes}
            onClose={() => setNewMixItems(null)}
          />
        )}

        {/* The rules stand over the board until they are answered: no close, no Escape. */}
        {pending && (
          <TermsDialog
            updating={me.termsAcceptedAt !== null}
            onClose={() => {}}
            mode={{
              kind: 'accept',
              onAccept: () => accept.mutate(),
              pending: accept.isPending,
              error: accept.isError ? errorText(accept.error) : undefined,
              onSignOut: () => signOut.mutate(),
              signingOut: signOut.isPending,
            }}
          />
        )}

        {/* What changed since the last visit, once the rules are out of the way. */}
        {showNotes && <ChangelogDialog onClose={() => setNotesClosed(true)} />}

        <nav
          aria-label={t('app.name')}
          className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-deep pb-[var(--safe-bottom)] lg:hidden"
        >
          <ul className="grid h-14 auto-cols-fr grid-flow-col">
            {tabs.map((item) => (
              <li key={item.to} className="min-w-0">
                <NavLink
                  to={item.to}
                  className={({ isActive }) =>
                    cx(
                      'flex h-full flex-col items-center justify-center gap-1 px-1 text-[12px] leading-4 transition-colors duration-150',
                      isCurrent(item, isActive) ? 'text-ink' : 'text-ink-3',
                    )
                  }
                >
                  <Icon icon={item.icon} />
                  <span className="flex max-w-full items-center gap-1">
                    <span className="truncate tracking-tight">{t(item.mobileLabel ?? item.label)}</span>
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      </PlayerPreviews>
    </PlayerProvider>
  );
}
