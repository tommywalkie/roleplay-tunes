import type { AiModel, AiProviderSettings, Me, SavedThread } from '@dnd/shared';
import {
  ChevronDown,
  CloudRain,
  Castle,
  Download,
  EllipsisVertical,
  History,
  Plus,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Users,
} from 'lucide-react';
import { getEncoding } from 'js-tiktoken';
import { Fragment, memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router';
import { useIntegrations } from '../api/chat';
import { Menu } from '../components/Menu';
import { Popover } from '../components/Popover';
import { AssistantSettings, usePreferences } from '../chat/AssistantSettings';
import { PermissionsDialog } from '../chat/PermissionsDialog';
import { Timeline } from '../chat/Timeline';
import { actionLabel, exportThread } from '../chat/export';
import { HistoryDialog } from '../chat/HistoryDialog';
import { ModelPicker } from '../chat/ModelPicker';
import { ProviderIcon } from '../chat/ProviderIcon';
import { useAssistant } from '../chat/useAssistant';
import { Dialog } from '../components/Dialog';
import { Page } from '../components/Page';
import { Button, cx, Icon, IconButton } from '../components/ui';
import { useI18n } from '../i18n';

const suggestions = [
  ['chat.suggest.tavern', Users],
  ['chat.suggest.rain', CloudRain],
  ['chat.suggest.mix', Castle],
] as const;

const tokenizer = getEncoding('cl100k_base');

export function AssistantPage({ me }: { me: Me }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { query } = useIntegrations(me);
  const preferences = usePreferences();
  const {
    threadId,
    turns,
    actions,
    busy,
    awaitingApproval,
    stop,
    send,
    changeModel,
    load,
    saving,
    saveError,
    retry,
  } = useAssistant(preferences.prefs, me.aiEnabled, () => void query.refetch());
  const [settings, setSettings] = useState(false);
  const [permissions, setPermissions] = useState(false);
  const [history, setHistory] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [selection, select] = useState<{ provider: string; model: string }>();
  const [draft, setDraft] = useState('');
  // Exact token count of the whole thread, reasoning and tool calls/results included.
  // Memoized: re-encoding on every keystroke made the composer laggy.
  const CONTEXT_MAX = 20_000;
  const contextTokens = useMemo(
    () =>
      turns.reduce((sum, turn) => {
        const text = [
          turn.question,
          ...turn.steps.map((s) => ('text' in s ? s.text : `${s.name}${s.input}${s.output ?? ''}`)),
        ].join('\n');
        return sum + tokenizer.encode(text).length;
      }, 0),
    [turns],
  );
  const contextPct = Math.min(100, (contextTokens / CONTEXT_MAX) * 100);
  const fmtTokens = (n: number) =>
    n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M` : n >= 1_000 ? `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K` : `${n}`;
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  // Stable per-turn action arrays, so memoized Timelines don't re-render on each keystroke.
  const actionsByTurn = useMemo(
    () => turns.map((_, i) => actions.filter((a) => a.turn === i)),
    [turns, actions],
  );
  function openThread(thread?: SavedThread) {
    const last = thread?.actions.findLast(
      (a) => a.kind === 'model' && a.turn === thread.turns.length,
    );
    const choice = last?.kind === 'model' ? last : thread?.turns.at(-1);
    select(choice ? { provider: choice.provider, model: choice.model } : undefined);
    follow.current = true;
    setDraft('');
    load(thread);
    setHistory(false);
  }
  const modelChanges = (index: number) =>
    actions.map((action, i) =>
      (action.kind === 'model' || action.kind === 'start') && action.turn === index ? (
        <p key={i} className="wrap-break-word text-center text-[13px] text-ink-2">
          {actionLabel(action, t)}
        </p>
      ) : null,
    );
  useEffect(() => {
    const el = list.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [turns]);
  useEffect(() => {
    const el = input.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [draft]);
  const options = (query.error || !me.aiEnabled ? [] : (query.data?.providers ?? [])).filter(
    (p) => p.enabled && p.models.length,
  );
  const provider =
    options.find((p) => p.provider === (selection?.provider ?? me.aiDefaultProvider)) ??
    (!selection && !me.aiDefaultProvider && options.length === 1 ? options[0] : undefined);
  const model = provider?.models.find((m) => m.id === (selection?.model ?? provider.defaultModel));
  const disabled = !options.length;
  const submit = (text: string) => {
    if (!text.trim() || (busy && !awaitingApproval) || disabled) return;
    if (!provider || !model) {
      setDraft(text);
      setPicking(true);
      return;
    }
    follow.current = true;
    setDraft('');
    void send(text.trim(), provider.provider, model.id);
  };
  const current = provider && model ? { provider: provider.provider, model: model.id } : selection;
  return (
    <div className="h-full min-h-0 [&>div:first-child]:h-full [&>div:first-child]:gap-4 [&>div:first-child]:pb-4 max-md:[&>div:first-child]:pt-1">
      <Page
        action={
          <>
            <IconButton
              icon={Plus}
              label={t('chat.new')}
              disabled={busy || saving}
              onClick={() => openThread()}
            />
            <IconButton
              icon={History}
              label={t('chat.history')}
              disabled={busy || saving}
              onClick={() => setHistory(true)}
            />
            <IconButton
              icon={EllipsisVertical}
              label={t('chat.more')}
              aria-haspopup="menu"
              aria-expanded={menuAnchor !== null}
              onClick={(e) => setMenuAnchor(e.currentTarget)}
            />
            {menuAnchor && (
              <Menu
                title={t('chat.more')}
                anchor={menuAnchor}
                onClose={() => setMenuAnchor(null)}
                items={[
                  {
                    label: t('chat.settings'),
                    icon: Settings,
                    onSelect: () => setSettings(true),
                  },
                  {
                    label: t('chat.permissions'),
                    icon: ShieldCheck,
                    onSelect: () => setPermissions(true),
                  },
                  {
                    label: t('ai.title'),
                    icon: Sparkles,
                    onSelect: () => navigate('/menu/settings/ai'),
                  },
                  // Nothing to export before the first turn.
                  ...(turns.length > 0
                    ? [
                        {
                          label: t('chat.exportThread'),
                          icon: Download,
                          onSelect: () => setExporting(true),
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </>
        }
      >
        <div className="mx-auto flex min-h-0 w-full max-w-[760px] flex-1 flex-col gap-4">
          <div
            ref={list}
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
            }}
            className="scroll-quiet flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-1 py-2"
          >
            {turns.length === 0 ? (
              <div className="my-auto flex flex-col items-center gap-5 py-4">
                <Icon icon={Sparkles} className="size-8 text-ink-2" />
                <h2 className="max-w-[32ch] text-center text-[22px] leading-7 font-medium">
                  {t('chat.empty.title')}
                </h2>
                <div className="flex w-full flex-wrap justify-center gap-2 md:grid md:grid-cols-3 md:justify-start">
                  {suggestions.map(([key, icon]) => (
                    <button
                      key={key}
                      disabled={disabled}
                      onClick={() => submit(t(key))}
                      className="flex w-max max-w-full items-center gap-3 rounded-[12px] border border-line bg-card p-4 text-left text-[14px] leading-5 transition-colors enabled:hover:bg-raised disabled:opacity-50 md:w-full md:flex-col md:items-start"
                    >
                      <Icon icon={icon} className="size-5 shrink-0 text-ink-2" />
                      {t(key)}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turns.map((turn, i) => (
                <Fragment key={i}>
                  {modelChanges(i)}
                  <Timeline
                    turn={turn}
                    prefs={preferences.prefs}
                    actions={actionsByTurn[i]}
                  />
                </Fragment>
              ))
            )}
            {/* Notifications need at least one message: an empty new thread shows none. */}
            {turns.length > 0 && modelChanges(turns.length)}
          </div>
          {saveError && (
            <div role="alert" className="flex items-center gap-2 text-[13px] text-danger">
              <span>
                {t('chat.saveFailed')} {saveError}
              </span>
              <Button disabled={busy || saving} onClick={retry}>
                {t('common.retry')}
              </Button>
            </div>
          )}
          {disabled && !busy && (
            <div role="status" className="flex flex-wrap items-center gap-3 text-[14px] text-ink-2">
              <span>{query.isFetching ? t('ai.loadingModels') : t('chat.noProvider')}</span>
              <Link className="underline underline-offset-4" to="/menu/settings/ai">
                {t('ai.title')}
              </Link>
              {me.aiEnabled && (
                <Button
                  variant="ghost"
                  busy={query.isFetching}
                  onClick={() => void query.refetch()}
                >
                  {t('common.retry')}
                </Button>
              )}
            </div>
          )}
          <div className="flex shrink-0 items-center justify-end gap-2 px-1 text-[12px] leading-4 text-ink-3">
            {/* The token count and the ring are one and the same popover trigger. */}
            <Popover
              label={t('chat.contextUsage')}
              note={
                <div>
                  <p className="mb-1.5 text-[13px] font-medium text-ink">
                    {t('chat.contextUsage')}
                    <span className="ml-1.5 text-[13px] font-normal text-ink-2">
                      ({contextTokens > 0 && contextPct < 1 ? '<1' : Math.round(contextPct)}%)
                    </span>
                  </p>
                  <p className="text-[13px] leading-5 text-ink-2">{t('chat.contextTooltip')}</p>
                </div>
              }
              triggerClassName="rounded-[6px] px-2.5 py-1.5 hover:bg-raised hover:text-ink"
              noteClassName="max-w-[500px]"
            >
              <span className="group flex items-center gap-2">
                <span className="tabular-nums">
                  {fmtTokens(contextTokens)} {t('chat.tokens')}
                </span>
                <svg viewBox="0 0 36 36" className="size-6 shrink-0 -rotate-90" aria-hidden>
                  <circle
                    cx="18"
                    cy="18"
                    r="15.9"
                    fill="none"
                    strokeWidth="4"
                    className="stroke-line-strong"
                  />
                  <circle
                    cx="18" cy="18"
                    r="15.9"
                    fill="none"
                    strokeWidth="4"
                    pathLength={100}
                    strokeDasharray={`${contextPct} 100`}
                    strokeLinecap="round"
                    className={cx(
                      'transition-colors duration-150',
                      contextPct >= 75 ? 'stroke-danger' : contextPct >= 50 ? 'stroke-lamp' : 'stroke-ink-2',
                    )}
                  />
                </svg>
              </span>
            </Popover>
          </div>
          {!disabled && (
          <ChatComposer
            inputRef={input}
            draft={draft}
            setDraft={setDraft}
            submit={submit}
            disabled={disabled}
            busy={busy}
            awaitingApproval={awaitingApproval}
            picking={() => setPicking(true)}
            provider={provider}
            model={model}
            stop={stop}
          />
          )}
        </div>
        {history && (
          <HistoryDialog
            userId={me.id}
            threadId={threadId}
            close={() => setHistory(false)}
            open={openThread}
          />
        )}
        {exporting && (
          <Dialog title={t('chat.exportThread')} onClose={() => setExporting(false)}>
            <div className="flex flex-wrap gap-3">
              {(['json', 'md'] as const).map((format) => (
                <Button
                  key={format}
                  icon={Download}
                  onClick={() => {
                    exportThread(format, turns, actions);
                    setExporting(false);
                  }}
                >
                  {format === 'json' ? 'JSON' : 'Markdown'}
                </Button>
              ))}
            </div>
          </Dialog>
        )}
        {settings && <AssistantSettings {...preferences} close={() => setSettings(false)} />}
        {permissions && (
          <PermissionsDialog {...preferences} close={() => setPermissions(false)} />
        )}
        {picking && (
          <ModelPicker
            providers={options}
            selected={current}
            onClose={() => setPicking(false)}
            onSelect={(next) => {
              changeModel(next, current);
              select(next);
              setPicking(false);
              input.current?.focus();
            }}
          />
        )}
      </Page>
    </div>
  );
}

/**
 * The chatbox on its own, memoized: typing updates only this component, never the
 * page or the chat history above it.
 */
const ChatComposer = memo(function ChatComposer({
  inputRef,
  draft,
  setDraft,
  submit,
  disabled,
  busy,
  awaitingApproval,
  picking,
  provider,
  model,
  stop,
}: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  setDraft: (v: string) => void;
  submit: (text: string) => void;
  disabled: boolean;
  busy: boolean;
  awaitingApproval: boolean;
  picking: () => void;
  provider: AiProviderSettings | undefined;
  model: AiModel | undefined;
  stop: () => void;
}) {
  const { t } = useI18n();
  return (
    <form
      className="chat-composer -mt-2 flex shrink-0 flex-col gap-3 rounded-[16px] border border-line bg-card p-3 focus-within:border-ink-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit(draft);
      }}
    >
      <textarea
        ref={inputRef}
        rows={1}
        maxLength={4000}
        disabled={disabled || (busy && !awaitingApproval)}
        value={draft}
        placeholder={t('chat.placeholder')}
        aria-label={t('chat.placeholder')}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit(draft);
          }
        }}
        className="max-h-32 min-h-6 w-full resize-none bg-transparent px-1 text-[15px] leading-6 outline-none placeholder:text-ink-3"
      />
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={disabled || busy}
          onClick={picking}
          className="flex min-w-0 items-center gap-2 rounded-[8px] px-2 py-2 text-[13px] text-ink-2 enabled:hover:bg-raised"
        >
          {provider && <ProviderIcon id={model?.id ?? provider.provider} name={model?.name} />}
          {provider && <span className="hidden truncate text-ink-3 sm:block">{provider.name}</span>}
          <span className="truncate">{model?.name ?? t('chat.model')}</span>
          <Icon icon={ChevronDown} className="size-4 shrink-0" />
        </button>
        {busy ? (
          <IconButton
            key="stop"
            type="button"
            label={t('chat.stop')}
            icon={Square}
            variant="danger"
            onClick={stop}
          />
        ) : (
          <IconButton
            key="send"
            type="submit"
            label={t('chat.send')}
            icon={Send}
            variant="ghost"
            disabled={disabled || !draft.trim()}
          />
        )}
      </div>
    </form>
  );
});
