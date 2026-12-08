import {
  type AdminLocalSource,
  type AdminPlugin,
  type ContactMessage,
  type Limits,
  type Locale,
  type Me,
} from '@dnd/shared';
import { LANGUAGE_MANIFESTS, SUPPORTED_LOCALES } from '../i18n/manifests';
import {
  AudioLines,
  Check,
  ChevronRight,
  FolderOpen,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  TriangleAlert,
  X,
} from 'lucide-react';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import {
  useAdminMessages,
  useAdminSettings,
  useAdminUsage,
  useAdminUsers,
  useSetDefaultLimits,
  useSetLanguages,
  useSetMessageRead,
  useSetSignups,
  type AdminUser,
  type DiskSplit,
} from '../api/admin';
import {
  useAdminPlugins,
  useLocalSources,
  useReloadPlugins,
  useRescanLocalSource,
  useSetPluginEnabled,
  useSetPluginEnv,
} from '../api/downloaders';
import { Cover } from '../components/Discover';
import { Disclosure } from '../components/Disclosure';
import { Thumb } from '../components/Illustration';
import { useToast } from '../components/Toasts';
import { fromLimitInputs, LimitFields, toLimitInputs } from '../components/LimitFields';
import { matches, NoMatch, Page, Pagination, QueryGate, usePages } from '../components/Page';
import {
  Button,
  cx,
  ErrorNote,
  Icon,
  IconButton,
  SearchField,
  Segmented,
  Spinner,
  TextInput,
} from '../components/ui';
import { ContactMessageDialog } from '../editors/ContactMessageDialog';
import { LocalSourceDialog } from '../editors/LocalSourceDialog';
import { UserDialog } from '../editors/UserDialog';
import { useI18n } from '../i18n';
import type { MessageKey } from '../i18n/translations/en';

/** The rules editor pulls in a whole rich-text engine: only the Admin page needs it. */
const RulesCard = lazy(() =>
  import('../editors/RulesCard').then((module) => ({ default: module.RulesCard })),
);

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-[16px] border border-line bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-[13px] leading-5 text-ink-2">{title}</h2>
        {hint && <p className="text-[13px] leading-5 text-ink-3">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const DISK_PARTS: { key: keyof DiskSplit; label: MessageKey; tone: string }[] = [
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
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-[4px]" aria-hidden>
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

function DefaultsCard({ defaults }: { defaults: Limits }) {
  const { t, errorText } = useI18n();
  const save = useSetDefaultLimits();
  const [inputs, setInputs] = useState(() => toLimitInputs(defaults));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = fromLimitInputs(inputs);
    // A default cannot be "none": an emptied field keeps its current value.
    const limits = { ...defaults };
    for (const key of Object.keys(limits) as (keyof Limits)[]) limits[key] = parsed[key] ?? defaults[key];
    setInputs(toLimitInputs(limits));
    save.mutate(limits);
  };

  return (
    <Card title={t('admin.defaults')} hint={t('admin.defaults.hint')}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.error && <ErrorNote>{errorText(save.error)}</ErrorNote>}
        <LimitFields value={inputs} onChange={setInputs} />
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" busy={save.isPending}>
            {t('common.save')}
          </Button>
          <span className="text-[13px] leading-5 text-ink-3" role="status">
            {save.isSuccess && t('admin.defaults.saved')}
          </span>
        </div>
      </form>
    </Card>
  );
}

/**
 * The languages the server rules can be written in. Every known language is listed with its
 * state from the manifests; the checkboxes choose which ones the rules editor offers. This
 * never stops a user from using the app in their own language.
 */
function LanguagesCard({ languages }: { languages: Locale[] | undefined }) {
  const { t, errorText } = useI18n();
  const save = useSetLanguages();
  const [draft, setDraft] = useState<Locale[] | null>(null);
  const current = draft ?? languages ?? [];

  const toggle = (code: Locale) =>
    setDraft(
      current.includes(code) ? current.filter((l) => l !== code) : [...current, code],
    );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (current.length === 0) return;
    save.mutate(current, { onSuccess: () => setDraft(null) });
  };

  return (
    <Card title={t('admin.languages')} hint={t('admin.languages.hint')}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.error && <ErrorNote>{errorText(save.error)}</ErrorNote>}
        <ul className="flex flex-col">
          {LANGUAGE_MANIFESTS.filter((m) =>
            (SUPPORTED_LOCALES as readonly string[]).includes(m.code),
          ).map((manifest) => {
            const on = current.includes(manifest.code as Locale);
            return (
              <li key={manifest.code} className="border-t border-line first:border-t-0">
                <label
                  className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-[14px] leading-5"
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(manifest.code as Locale)}
                    aria-label={t('admin.languages.toggle', { name: manifest.name })}
                    className="size-4 shrink-0 accent-current"
                  />
                  <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                    <span className="truncate font-medium">{manifest.name}</span>
                    <span className="font-mono text-[12px] leading-4 text-ink-3">
                      {manifest.code}
                    </span>
                  </span>
                  {!manifest.supported && (
                    <span className="shrink-0 text-[12px] leading-4 text-ink-3">
                      {manifest.planned
                        ? t('admin.languages.planned')
                        : t('translations.level.not-supported')}
                    </span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-3">
          <Button
            type="submit"
            variant="primary"
            busy={save.isPending}
            disabled={draft === null || current.length === 0}
          >
            {t('common.save')}
          </Button>
          <span className="text-[13px] leading-5 text-ink-3" role="status">
            {save.isSuccess && draft === null && t('admin.languages.saved')}
          </span>
        </div>
      </form>
    </Card>
  );
}

/** A plugin's variables (`ctx.env`), as name and value rows, saved all at once. */
/**
 * A plugin's declared variables, as its manifest lists them (`envFields`): one labelled field
 * each, masked when it is a password, marked when required. Shown only when the plugin
 * declares at least one.
 */
function PluginEnvEditor({ plugin }: { plugin: AdminPlugin }) {
  const { t, errorText, locale } = useI18n();
  const save = useSetPluginEnv();
  const fields = plugin.envFields;
  const [values, setValues] = useState(() =>
    Object.fromEntries(fields.map((field) => [field.name, plugin.env[field.name] ?? ''])),
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate({ id: plugin.id, env: { ...plugin.env, ...values } });
  };

  if (fields.length === 0) return null;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 p-4">
      {save.error && <ErrorNote>{errorText(save.error)}</ErrorNote>}
      {fields.map((field) => {
        const description = field.description[locale] ?? field.description.en ?? '';
        const placeholder = field.placeholder?.[locale] ?? field.placeholder?.en ?? '';
        return (
          <div key={field.name} className="flex flex-col gap-1">
            <label className="flex items-center gap-2 text-[13px] leading-5 font-medium text-ink" htmlFor={`env-${plugin.id}-${field.name}`}>
              <span className="font-mono">{field.name}</span>
              {field.required && <span className="text-danger">*</span>}
            </label>
            {description && <p className="text-[13px] leading-5 text-ink-3">{description}</p>}
            <TextInput
              id={`env-${plugin.id}-${field.name}`}
              type={field.type === 'password' ? 'password' : 'text'}
              placeholder={placeholder}
              value={values[field.name] ?? ''}
              onChange={(e) => setValues((current) => ({ ...current, [field.name]: e.target.value }))}
              className="min-w-0 font-mono"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" busy={save.isPending}>
          {t('common.save')}
        </Button>
        <span className="text-[13px] leading-5 text-ink-3" role="status">
          {save.isSuccess && t('admin.plugins.env.saved')}
        </span>
      </div>
    </form>
  );
}

/**
 * One plugin folder, drawn like a Discover source row: its icon, name, version and maker.
 * A plugin that loaded says nothing more; one that did not says why. Then its variables.
 */
function PluginRow({ plugin }: { plugin: AdminPlugin }) {
  const { t } = useI18n();
  const toggle = useSetPluginEnabled();
  const facts = [plugin.version, plugin.developer].filter(Boolean).join(' · ');
  return (
    <li className="flex flex-col gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <div className="flex min-w-0 items-center gap-3">
        <Cover src={plugin.icon ?? undefined} fallback={AudioLines} fit="icon" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] leading-5 font-medium text-ink">
            {plugin.name ?? plugin.folder}
          </span>
          {facts && <span className="truncate text-[13px] leading-5 text-ink-2">{facts}</span>}
          {plugin.status === 'failed' && (
            <span className="text-[13px] leading-5 break-words text-danger">
              {t('admin.plugins.failed', { reason: plugin.error ?? '' })}
            </span>
          )}
          {plugin.status === 'loaded' && (
            <span
              className={`flex items-center gap-1 text-[13px] leading-5 ${plugin.ready ? 'text-ok' : 'text-ink-3'}`}
            >
              <Icon icon={plugin.ready ? Check : TriangleAlert} className="size-3.5" />
              {t(plugin.ready ? 'admin.plugins.ready' : 'admin.plugins.notReady')}
            </span>
          )}
        </div>
        <Segmented
          value={plugin.enabled ? 'on' : 'off'}
          onChange={(value) => toggle.mutate({ id: plugin.id, enabled: value === 'on' })}
          options={[
            { value: 'off', label: t('admin.plugins.disabled'), icon: X },
            { value: 'on', label: t('admin.plugins.enabled'), icon: Check },
          ]}
          label={t('admin.plugins.toggle', { name: plugin.name ?? plugin.folder })}
        />
      </div>
      {plugin.envFields.length > 0 && (
        <Disclosure title={t('admin.plugins.env')}>
          <PluginEnvEditor key={JSON.stringify(plugin.env)} plugin={plugin} />
        </Disclosure>
      )}
    </li>
  );
}

/** The plugins folder: every plugin found, and a reload that reads it again. */
function PluginsCard() {
  const { t, errorText } = useI18n();
  const plugins = useAdminPlugins();
  const reload = useReloadPlugins();
  const toast = useToast();
  const list = plugins.data?.plugins ?? [];
  return (
    <Card title={t('admin.plugins')} hint={t('admin.plugins.hint')}>
      {plugins.error && <ErrorNote>{errorText(plugins.error)}</ErrorNote>}
      {reload.error && <ErrorNote>{errorText(reload.error)}</ErrorNote>}
      {plugins.isLoading ? (
        <Spinner label={t('admin.plugins')} />
      ) : list.length === 0 ? (
        <p className="text-[13px] leading-5 text-ink-3">{t('admin.plugins.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((plugin) => (
            <PluginRow key={plugin.id} plugin={plugin} />
          ))}
        </ul>
      )}
      <Button
        variant="secondary"
        className="self-start"
        busy={reload.isPending}
        onClick={() =>
          reload.mutate(undefined, {
            onSuccess: () => toast(t('admin.plugins.reloadedToast'), 'success'),
          })
        }
      >
        {t('admin.plugins.reload')}
      </Button>
    </Card>
  );
}

/** One local folder: how it looks, where it is, what its last scan found, and its actions. */
function LocalSourceRow({ source, onEdit }: { source: AdminLocalSource; onEdit: () => void }) {
  const { t, tn } = useI18n();
  const toast = useToast();
  const rescan = useRescanLocalSource();
  const status = source.scanning
    ? t('admin.local.scanning')
    : source.scanError
      ? t('admin.local.scanFailed', { reason: source.scanError })
      : tn('admin.local.files', source.fileCount);
  return (
    <li className="flex items-center gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <Thumb value={source.illustration} fallback={FolderOpen} size="size-11" className="shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] leading-5 font-medium text-ink">{source.name}</span>
        <span className="truncate font-mono text-[12px] leading-5 text-ink-2" title={source.path}>
          {source.path}
        </span>
        <span
          className={cx(
            'flex items-center gap-1.5 text-[13px] leading-5',
            source.scanError && !source.scanning ? 'text-danger' : 'text-ink-3',
          )}
        >
          {source.scanning && <Icon icon={LoaderCircle} className="size-4 animate-spin" />}
          {status}
        </span>
      </div>
      <IconButton
        icon={RefreshCw}
        label={t('admin.local.rescan', { name: source.name })}
        disabled={source.scanning}
        busy={rescan.isPending}
        onClick={() =>
          rescan.mutate(source.id, {
            onSuccess: () => toast(t('admin.local.rescanToast', { name: source.name }), 'success'),
          })
        }
        className="shrink-0"
      />
      <IconButton
        icon={Pencil}
        label={t('admin.local.editItem', { name: source.name })}
        onClick={onEdit}
        className="shrink-0"
      />
    </li>
  );
}

/**
 * Folders of the server offered as sources in Discover. Their files are used where they are:
 * a sound saved from one links to the file, and takes nobody's storage.
 */
function LocalSourcesCard({ me }: { me: Me }) {
  const { t, errorText } = useI18n();
  const sources = useLocalSources();
  const list = sources.data?.sources ?? [];
  // 'new' adds a folder; an id edits that one.
  const [editing, setEditing] = useState<string | null>(null);
  const edited = list.find((s) => s.id === editing);
  return (
    <Card title={t('admin.local')} hint={t('admin.local.hint')}>
      {sources.error && <ErrorNote>{errorText(sources.error)}</ErrorNote>}
      {sources.isLoading ? (
        <Spinner label={t('admin.local')} />
      ) : list.length === 0 ? (
        <p className="text-[13px] leading-5 text-ink-3">{t('admin.local.empty')}</p>
      ) : (
        <ul aria-label={t('admin.local')} className="flex flex-col gap-3">
          {list.map((source) => (
            <LocalSourceRow key={source.id} source={source} onEdit={() => setEditing(source.id)} />
          ))}
        </ul>
      )}
      <Button variant="secondary" icon={Plus} className="self-start" onClick={() => setEditing('new')}>
        {t('admin.local.add')}
      </Button>
      {editing && (editing === 'new' || edited) && (
        <LocalSourceDialog source={edited} me={me} onClose={() => setEditing(null)} />
      )}
    </Card>
  );
}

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

/** Rows of the users list per page: each one is tall, and the list sits under four cards. */
const USERS_PER_PAGE = 8;

/** Rows of the messages list per page. */
const MESSAGES_PER_PAGE = 10;

function MessageRow({ message, onOpen }: { message: ContactMessage; onOpen: () => void }) {
  const { locale } = useI18n();
  const unread = message.readAt === null;
  const when = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
    new Date(message.createdAt),
  );
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-16 w-full items-center gap-4 rounded-[10px] px-3 py-2 text-left transition-colors duration-150 hover:bg-raised"
      >
        <span
          aria-hidden
          className={cx('size-2 shrink-0 rounded-full', unread ? 'bg-ink-2' : 'bg-transparent')}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cx('truncate text-[15px] leading-5', unread ? 'font-medium text-ink' : 'text-ink-2')}>
            {message.name}
          </span>
          <span className="truncate text-[13px] leading-5 text-ink-2">{message.email}</span>
          <span className="truncate text-[12px] leading-4 text-ink-3">
            {message.message.split('\n')[0]}
          </span>
        </span>
        <span className="shrink-0 text-[12px] leading-4 text-ink-3">{when}</span>
        <Icon icon={ChevronRight} className="text-ink-3" />
      </button>
    </li>
  );
}

export function AdminPage({ me }: { me: Me }) {
  const { t } = useI18n();
  const settings = useAdminSettings();
  const users = useAdminUsers();
  const messages = useAdminMessages();
  const usage = useAdminUsage();
  const setRead = useSetMessageRead();
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [messageQuery, setMessageQuery] = useState('');
  const [openMessageId, setOpenMessageId] = useState<string | null>(null);

  const all = users.data ?? [];
  const found = all.filter((u) => matches(`${u.name} ${u.email}`, query));
  const pages = usePages(found, query, USERS_PER_PAGE);
  const opened = all.find((u) => u.id === openId);

  const allMessages = messages.data ?? [];
  const foundMessages = allMessages.filter((m) =>
    matches(`${m.name} ${m.email} ${m.message}`, messageQuery),
  );
  const messagePages = usePages(foundMessages, messageQuery, MESSAGES_PER_PAGE);
  const openedMessage = allMessages.find((m) => m.id === openMessageId);
  // Opening a new message reads it; the list shows the rest as unread.
  const openMessage = (message: ContactMessage) => {
    if (message.readAt === null) setRead.mutate({ id: message.id, read: true });
    setOpenMessageId(message.id);
  };

  return (
    <Page title={t('admin.title')}>
      <QueryGate
        loading={settings.isLoading || users.isLoading || messages.isLoading || usage.isLoading}
        error={settings.error ?? users.error ?? messages.error ?? usage.error}
        onRetry={() =>
          void Promise.all([
            settings.refetch(),
            users.refetch(),
            messages.refetch(),
            usage.refetch(),
          ])
        }
      >
        {settings.data && usage.data && (
          <div className="flex max-w-[960px] flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="flex flex-col gap-4">
                <DiskCard disk={usage.data.current} />
                <SignupsCard open={settings.data.signupsOpen} />
                <LanguagesCard languages={settings.data.languages} />
              </div>
              <DefaultsCard defaults={settings.data.defaults} />
            </div>

            <Suspense fallback={null}>
              <RulesCard />
            </Suspense>

            <PluginsCard />

            <LocalSourcesCard me={me} />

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
                // As tall as its rows: no box of its own, so the page is the one thing
                // that scrolls.
                <ul
                  aria-label={t('admin.users')}
                  className={cx('-mx-3 flex flex-col gap-0.5', pages.motion)}
                >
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

            <section className="flex flex-col gap-3 rounded-[16px] border border-line bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 className="flex items-baseline gap-2 text-[13px] leading-5 text-ink-2">
                    {t('admin.contact')}
                    <span className="font-mono text-[12px] text-ink-3 tabular-nums">
                      {allMessages.length}
                    </span>
                  </h2>
                  <p className="text-[13px] leading-5 text-ink-3">{t('admin.contact.hint')}</p>
                </div>
                <SearchField
                  value={messageQuery}
                  onChange={setMessageQuery}
                  label={t('admin.contact.search')}
                  className="w-full sm:w-[280px]"
                />
              </div>
              {allMessages.length === 0 ? (
                <p className="px-3 py-6 text-center text-[13px] leading-5 text-ink-3">
                  {t('admin.contact.empty')}
                </p>
              ) : foundMessages.length === 0 ? (
                <NoMatch query={messageQuery.trim()} />
              ) : (
                <ul
                  aria-label={t('admin.contact')}
                  className={cx('-mx-3 flex flex-col gap-0.5', messagePages.motion)}
                >
                  {messagePages.shown.map((message) => (
                    <MessageRow
                      key={message.id}
                      message={message}
                      onOpen={() => openMessage(message)}
                    />
                  ))}
                </ul>
              )}
              <Pagination pages={messagePages} className="self-center" />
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

      {openedMessage && (
        <ContactMessageDialog message={openedMessage} onClose={() => setOpenMessageId(null)} />
      )}
    </Page>
  );
}
