import type { AiProviderSettings, Me, SetAiProviderRequest } from '@dnd/shared';
import { AI_PROVIDER_ENDPOINTS } from '@dnd/shared';
import { Check, CheckCircle2, ChevronDown, CircleSlash, HelpCircle, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { Fragment, memo, useLayoutEffect, useRef, useState } from 'react';
import { useIntegrationChange, useIntegrations } from '../api/chat';
import { ProviderIcon } from '../chat/ProviderIcon';
import { ModelPicker } from '../chat/ModelPicker';
import { useSetAiEnabled } from '../api/hooks';
import { Page, QueryGate } from '../components/Page';
import { Button, ErrorNote, Field, Icon, IconButton, Segmented, Select, TextInput, cx } from '../components/ui';
import { Dialog } from '../components/Dialog';
import { useI18n } from '../i18n';

type Save = (provider: string, body: SetAiProviderRequest | null, done?: () => void) => void;

/** Where each official integration's API key is created, and whether a subscription note applies. */
const KEY_HELP: Record<string, { url: string; subscriptionNote?: boolean }> = {
  openrouter: { url: 'https://openrouter.ai/workspaces/default/keys' },
  mistral: { url: 'https://admin.mistral.ai/organization/api-keys' },
  openai: { url: 'https://platform.openai.com/settings/organization/api-keys', subscriptionNote: true },
  anthropic: { url: 'https://platform.claude.com/keys/api-keys', subscriptionNote: true },
};
/** Lines a text takes at `charsPerLine`, computed purely mathematically. */
function countLines(text: string, charsPerLine: number): number {
  return Math.max(1, Math.ceil(text.length / Math.max(1, charsPerLine)));
}

/** Popular labs/models each integration gives access to, shown under the endpoint with their logos inline. */
const BRANDS: Record<string, { name: string; icon: string }[]> = {
  openrouter: [
    { name: 'Claude', icon: 'claude' },
    { name: 'ChatGPT', icon: 'openai' },
    { name: 'Gemini', icon: 'google' },
    { name: 'Mistral', icon: 'mistral' },
    { name: 'DeepSeek', icon: 'deepseek' },
    { name: 'Qwen', icon: 'qwen' },
    { name: 'Grok', icon: 'xai' },
    { name: 'GLM', icon: 'z-ai' },
  ],
  mistral: [
    { name: 'Mistral', icon: 'mistral' },
    { name: 'DeepSeek', icon: 'deepseek' },
    { name: 'GLM', icon: 'z-ai' },
  ],
};

const Integration = memo(function Integration({ p, me }: { p: AiProviderSettings; me: Me }) {
  const edit = useIntegrationChange(me);
  const toggle = useSetAiEnabled();
  const save: Save = (provider, body, done) =>
    edit.mutate(
      { provider, body },
      {
        onSuccess: () => {
          done?.();
          if (!body && me.aiDefaultProvider === provider)
            toggle.mutate({ enabled: true, defaultProvider: null });
        },
      },
    );
  const selected = p.models.find((m) => m.id === p.defaultModel);
  const { t, tn } = useI18n();
  const [key, setKey] = useState('');
  const [remove, setRemove] = useState(false);
  const [picking, setPicking] = useState(false);
  // Cards start closed when the page opens.
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  // Gaps whose "et" renders at the start of a line: those get a narrow separator (plain
  // breakable space) so the line starts flush; the others keep the wide nbsp gap.
  const [narrowGaps, setNarrowGaps] = useState<number[]>([]);
  const hintRef = useRef<HTMLParagraphElement>(null);
  // Detect, in JS and on the real layout, which "et" separators land at a line start.
  useLayoutEffect(() => {
    const el = hintRef.current;
    if (!el) return;
    const left = el.getBoundingClientRect().left;
    const narrow = [...el.querySelectorAll('[data-gap]')]
      .filter((s) => Math.abs(s.getBoundingClientRect().left - left) < 2)
      .map((s) => Number((s as HTMLElement).dataset.gap));
    if (narrow.length !== narrowGaps.length || narrow.some((n, i) => n !== narrowGaps[i]))
      setNarrowGaps(narrow);
  }, [narrowGaps, open, p.provider]);
  const chooseDefault = (defaultModel: string | null) => {
    setPicking(false);
    if (defaultModel !== p.defaultModel) save(p.provider, { defaultModel });
  };
  const custom = p.provider.startsWith('custom-');
  const connected = p.enabled && !p.error && p.models.length > 0;
  return (
    <fieldset
      aria-labelledby={`provider-${p.provider}`}
      disabled={edit.isPending}
      className="@container flex min-w-0 flex-col overflow-x-clip rounded-[16px] border border-line bg-card p-4"
    >
      <header
        onClick={() => setOpen((v) => !v)}
        className={cx(
          '@container flex cursor-pointer flex-col gap-1',
          open && 'border-b border-line pb-4',
        )}
      >
        <div className="flex items-center gap-3">
          <h2 id={`provider-${p.provider}`} className="min-w-0 flex-1 text-[20px] font-medium leading-6 text-ink">
            <button
              type="button"
              aria-expanded={open}
              className="flex min-w-0 items-center gap-3 [&>img]:size-6 [&>svg]:size-6"
            >
              <ProviderIcon id={p.provider} />
              <span className="truncate">{p.name}</span>
              <Icon
                icon={connected ? CheckCircle2 : CircleSlash}
                className={cx('size-5 shrink-0', connected ? 'text-ok' : 'text-ink-3')}
              />
            </button>
          </h2>
          <button
            type="button"
            aria-expanded={open}
            aria-label={p.name}
            className="flex h-11 min-w-24 flex-1 items-center justify-end p-0 text-ink-2 transition-colors duration-150 hover:text-ink"
          >
            <Icon
              icon={ChevronDown}
              className={cx('size-4 transition-transform duration-150', open && 'rotate-180')}
            />
          </button>
        </div>
        {(() => {
          const brands = BRANDS[p.provider];
          if (!brands) return null;
          const [before, after] = t(
            p.provider === 'mistral' ? 'ai.brands.mistral' : 'ai.brands.openrouter',
          ).split('{models}');
          // Wide separator (nbsp + space) around the "et"; narrow (plain space) for the gaps
          // detected in JS as starting a line, so those lines begin flush with zero gap.
          const and = t('ai.brands.and');
          const wide = `\u00A0 ${and}\u00A0\u00A0`;
          const text = before + brands.map((b) => b.name).join(wide) + after;
          return (
            <p
              ref={hintRef}
              className="max-w-[56ch] text-[13px] leading-5 text-ink-2"
              data-lines={countLines(text, 56)}
            >
              {before}
              {brands.map((b, i) => (
                <Fragment key={b.name}>
                  {i > 0 && (
                    <span data-gap={i}>
                      {narrowGaps.includes(i) ? ` ${and}\u00A0\u00A0` : wide}
                    </span>
                  )}
                  <span className="inline-flex items-center whitespace-nowrap font-medium text-ink [&>img]:ml-1 [&>img]:size-[13px] [&>svg]:ml-1 [&>svg]:size-[13px]">
                    {b.name}
                    <ProviderIcon id={b.icon} />
                  </span>
                </Fragment>
              ))}
              {after}
            </p>
          );
        })()}
      </header>
      <div
        className={cx(
          'grid w-full min-w-0 grid-cols-[minmax(0,1fr)] transition-[grid-template-rows] duration-200 ease-out',
          open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
      >
        <div className="flex min-h-0 w-full min-w-0 flex-col gap-5 overflow-hidden px-2">
          <div className="w-full pt-4 @md:w-[280px]">
            <Segmented
              label={t('ai.toggleProvider', { provider: p.name })}
              value={p.enabled ? 'on' : 'off'}
              onChange={(value) => {
                if ((value === 'on') !== p.enabled) save(p.provider, { enabled: value === 'on' });
              }}
              options={[
                { value: 'off', label: t('admin.plugins.disabled'), icon: X },
                { value: 'on', label: t('admin.plugins.enabled'), icon: Check },
              ]}
            />
          </div>
      {edit.error && <ErrorNote>{edit.error.message}</ErrorNote>}
      {!custom && (AI_PROVIDER_ENDPOINTS[p.provider]?.length ?? 0) > 0 && (
        <label className="flex flex-col gap-2 text-[13px] text-ink-2">
          {t('ai.endpoint')}
          <Select
            value={p.baseUrl}
            onChange={(e) => save(p.provider, { endpoint: e.target.value })}
          >
            {AI_PROVIDER_ENDPOINTS[p.provider].map((url) => (
              <option key={url} value={url}>
                {url}
              </option>
            ))}
          </Select>
          {p.provider === 'openrouter' && (
            <p className="text-[13px] leading-5 text-ink-3">
              <strong className="font-medium text-ink">{t('common.attention')}</strong>{' '}
              {t('ai.regionalWarning')}
            </p>
          )}
        </label>
      )}
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim()) save(p.provider, { apiKey: key.trim() }, () => setKey(''));
        }}
      >
        <div className="flex items-center gap-1">
          <label htmlFor={p.provider} className="text-[13px] text-ink-2">
            {t(custom ? 'chat.optionalKey' : 'ai.apiKey')}
          </label>
          <IconButton
            variant="ghost"
            icon={HelpCircle}
            label={t('ai.keyHelp.title')}
            className="size-6"
            onClick={() => setHelp(true)}
          />
        </div>
        <div className="flex gap-2">
          <TextInput
            className="min-w-0 flex-1"
            type="password"
            id={p.provider}
            autoComplete="new-password"
            placeholder={t(p.hasApiKey ? 'ai.keyStored' : 'ai.keyPlaceholder')}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <Button type="submit" disabled={!key.trim()}>
            {t('common.save')}
          </Button>
          {p.hasApiKey && (
            <IconButton
              variant="danger"
              icon={Trash2}
              label={t('chat.clearKey')}
              onClick={() => save(p.provider, { apiKey: '', enabled: false })}
            />
          )}
        </div>
        {(p.provider === 'anthropic' || p.provider === 'openai') && (
          <p className="text-[13px] leading-4 text-ink-2">
            <strong className="font-medium text-ink">{t('ai.keyNote.label')}</strong>:{' '}
            {t(p.provider === 'anthropic' ? 'ai.keyNote.anthropic' : 'ai.keyNote.openai')}
          </p>
        )}
      </form>
      {p.enabled && (
        <div className="flex flex-col gap-2 text-[13px] text-ink-2">
          {p.error ? (
            <ErrorNote>{p.error}</ErrorNote>
          ) : p.models.length ? (
            <>
              <label htmlFor={`model-${p.provider}`}>{t('ai.defaultModel')}</label>
              <button
                id={`model-${p.provider}`}
                type="button"
                aria-haspopup="dialog"
                className="flex min-h-11 w-full items-center gap-2 rounded-[10px] border border-line bg-raised px-3 text-left text-[14px] text-ink hover:border-line-strong"
                onClick={() => setPicking(true)}
              >
                {selected && <ProviderIcon id={selected.id} name={selected.name} />}
                <span className="min-w-0 flex-1 truncate">{selected?.name ?? t('ai.noDefaultModel')}</span>
                <Icon icon={ChevronDown} className="size-4 shrink-0 text-ink-2" />
              </button>
              {picking && (
                <ModelPicker
                  providers={[p]}
                  selected={selected && { provider: p.provider, model: selected.id }}
                  onSelect={({ model }) => chooseDefault(model)}
                  onClear={() => chooseDefault(null)}
                  onClose={() => setPicking(false)}
                />
              )}
            </>
          ) : (
            t(!custom && !p.hasApiKey ? 'ai.keyPlaceholder' : 'ai.noModels')
          )}
          {(custom || p.hasApiKey) && (
            <div className="flex items-center gap-1">
              {connected && <span>{tn('ai.modelsCount', p.models.length)}</span>}
              <IconButton
                variant="ghost"
                icon={RefreshCw}
                label={t('ai.loadModels')}
                busy={edit.isPending && !edit.variables?.body}
                onClick={() => edit.mutate({ provider: p.provider })}
              />
            </div>
          )}
        </div>
      )}
      {custom && (
        <div className="mt-auto flex flex-wrap justify-end gap-2 border-t border-line pt-2">
          <Button variant="ghost" onClick={() => setRemove(true)}>
            {t('common.remove')}
          </Button>
        </div>
      )}
        </div>
      </div>
      {help && (
        <Dialog title={t('ai.keyHelp.title')} onClose={() => setHelp(false)}>
          <div className="flex flex-col gap-2 text-[14px] leading-5 text-ink-2">
            {custom ? (
              <p>{t('ai.keyHelp.custom')}</p>
            ) : (
              (() => {
                const url = KEY_HELP[p.provider]?.url ?? p.baseUrl;
                return (
                  <>
                    <p>{t('ai.keyHelp.hint')}</p>
                    <p className="pb-2 leading-6">
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block break-all text-ink underline underline-offset-4"
                      >
                        {url}
                      </a>
                    </p>
                    {KEY_HELP[p.provider]?.subscriptionNote && (
                      <p>
                        <strong className="font-medium text-ink">{t('ai.keyNote.label')}</strong>
                        {' : '}
                        {t('ai.keyHelp.subscriptionNote')}
                      </p>
                    )}
                  </>
                );
              })()
            )}
          </div>
        </Dialog>
      )}
      {remove && (
        <Dialog title={t('common.removeItem', { name: p.name })} onClose={() => setRemove(false)}>
          <div className="flex gap-2">
            <Button onClick={() => setRemove(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" onClick={() => save(p.provider, null)}>
              {t('common.remove')}
            </Button>
          </div>
        </Dialog>
      )}
    </fieldset>
  );
});

export function SettingsAiPage({ me }: { me: Me }) {
  const { t, errorText } = useI18n();
  const toggle = useSetAiEnabled();
  const { query } = useIntegrations(me);
  const save = useIntegrationChange(me);
  const [adding, setAdding] = useState(false);
  const customFields = useRef<HTMLDivElement>(null);
  const options = query.data?.providers ?? [];
  return (
    <Page title={t('ai.title')} parent={{ label: t('nav.menu'), to: '/menu' }}>
      <div className="@container flex max-w-[1040px] flex-col gap-5">
        <fieldset disabled={toggle.isPending} className="flex min-w-0 flex-col gap-3 rounded-[16px] border border-line bg-card p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[20px] font-medium leading-6">{t('settings.ai.toggle')}</h2>
            <Segmented
              label={t('settings.ai.toggle')}
              value={me.aiEnabled ? 'on' : 'off'}
              onChange={(value) => {
                if ((value === 'on') !== me.aiEnabled) toggle.mutate({ enabled: value === 'on' });
              }}
              options={[
                { value: 'off', label: t('admin.plugins.disabled'), icon: X },
                { value: 'on', label: t('admin.plugins.enabled'), icon: Check },
              ]}
            />
          </div>
          <p className="max-w-[72ch] text-[14px] leading-5 text-ink-2">
            {t('settings.ai.description')}
          </p>
          {toggle.error && <ErrorNote>{errorText(toggle.error)}</ErrorNote>}
          {me.aiEnabled && (
            <label className="flex flex-col gap-2 border-t border-line pt-4 text-[13px] text-ink-2 @md:flex-row @md:items-center @md:justify-between">
              {t('settings.ai.defaultProvider')}
              <Select
                className="w-full @md:max-w-[280px]"
                value={me.aiDefaultProvider ?? ''}
                onChange={(e) =>
                  toggle.mutate({ enabled: true, defaultProvider: e.target.value || null })
                }
              >
                <option value="">{t('settings.ai.noDefaultProvider')}</option>
                {options.map((p) => (
                  <option key={p.provider} disabled={!p.models.length} value={p.provider}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </fieldset>
        {me.aiEnabled && (
          <QueryGate
            loading={query.isLoading}
            error={query.error}
            onRetry={() => void query.refetch()}
          >
            <div className="flex flex-wrap gap-2">
              <Button
                icon={Plus}
                onClick={() => {
                  save.reset();
                  setAdding(true);
                }}
              >
                {t('chat.custom')}
              </Button>
            </div>
            {save.error && !adding && <ErrorNote>{save.error.message}</ErrorNote>}
            <div className="flex min-w-0 flex-col gap-4">
              {options.map((p) => (
                <Integration key={p.provider} p={p} me={me} />
              ))}
            </div>
            {adding && (
              <Dialog
                title={t('chat.custom')}
                onClose={() => setAdding(false)}
                onSubmit={() => {
                  const form = customFields.current?.closest('form');
                  if (save.isPending || !form?.reportValidity()) return;
                  const data = new FormData(form);
                  save.mutate(
                    {
                      provider: `custom-${crypto.randomUUID()}`,
                      body: {
                        name: String(data.get('name')),
                        baseUrl: String(data.get('url')),
                        apiKey: String(data.get('key')),
                        enabled: true,
                      },
                    },
                    { onSuccess: () => setAdding(false) },
                  );
                }}
              >
                <div ref={customFields} className="flex flex-col gap-6">
                  <Field label={t('common.name')}>
                    {(id) => <TextInput id={id} required name="name" maxLength={64} />}
                  </Field>
                  <Field label={t('chat.baseUrl')}>
                    {(id) => (
                      <TextInput
                        id={id}
                        type="url"
                        required
                        pattern="https://.+|http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?(/.*)?"
                        placeholder="https://example.com/v1"
                        name="url"
                      />
                    )}
                  </Field>
                  <Field label={t('chat.optionalKey')}>
                    {(id) => (
                      <TextInput id={id} type="password" autoComplete="new-password" name="key" />
                    )}
                  </Field>
                  {save.error && <ErrorNote>{save.error.message}</ErrorNote>}
                  <Button type="submit" variant="primary" busy={save.isPending}>
                    {t('common.add')}
                  </Button>
                </div>
              </Dialog>
            )}
          </QueryGate>
        )}
      </div>
    </Page>
  );
}
