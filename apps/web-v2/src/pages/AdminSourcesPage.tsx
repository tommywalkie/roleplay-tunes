import type { AdminLocalSource, AdminPlugin, Me } from '@dnd/shared';

import {
  AudioLines,
  Check,
  FolderOpen,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  TriangleAlert,
  X,
} from 'lucide-react';

import { useState, type ReactNode } from 'react';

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

import { Page, QueryGate } from '../components/Page';

import {
  Button,
  cx,
  ErrorNote,
  Icon,
  IconButton,
  Segmented,
  Spinner,
  TextInput,
} from '../components/ui';

import { LocalSourceDialog } from '../editors/LocalSourceDialog';

import { useI18n } from '../i18n';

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

/** A plugin's declared variables, as its manifest lists them (`envFields`). */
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

/** One plugin folder, drawn like a Discover source row. */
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
      <Thumb value={source.illustration} fallback={FolderOpen} size="size-11" className="shrink-0 bg-deep!" />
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

/** Folders of the server offered as sources in Discover. */
function LocalSourcesCard({ me }: { me: Me }) {
  const { t, errorText } = useI18n();
  const sources = useLocalSources();
  const list = sources.data?.sources ?? [];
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

/** The admin's sources page: downloader plugins and local folders. */
export function AdminSourcesPage({ me }: { me: Me }) {
  const { t } = useI18n();
  const plugins = useAdminPlugins();
  const sources = useLocalSources();

  return (
    <Page title={t('admin.sources.title')} parent={{ label: t('nav.admin'), to: '/admin' }}>
      <QueryGate
        loading={plugins.isLoading || sources.isLoading}
        error={plugins.error ?? sources.error}
        onRetry={() => {
          void plugins.refetch();
          void sources.refetch();
        }}
      >
        <div className="flex max-w-[960px] flex-col gap-4">
          <PluginsCard />
          <LocalSourcesCard me={me} />
        </div>
      </QueryGate>
    </Page>
  );
}
