import {
  Brain,
  ChevronRight,
  Sparkles,
  Check,
  LoaderCircle,
  TriangleAlert,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { memo, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { ThreadAction } from '@dnd/shared';
import { actionLabel } from './export';
import { Button, cx, Icon } from '../components/ui';
import { useI18n } from '../i18n';
import type { Preferences } from './AssistantSettings';
import { Markdown } from './markdown';

export type Step =
  | { kind: 'reasoning' | 'text'; text: string; active?: boolean }
  | {
      kind: 'tool';
      id: string;
      name: string;
      input: string;
      output?: string;
      failed?: boolean;
      approve?: (ok: boolean) => void;
    };
export interface Turn {
  provider: string;
  model: string;
  question: string;
  steps: Step[];
  busy: boolean;
  error?: string;
  stopped?: boolean;
}
function pretty(value: string) {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

type T = ReturnType<typeof useI18n>['t'];
type TN = ReturnType<typeof useI18n>['tn'];

/** One-line human preview of a tool call, instead of raw JSON. */
function toolPreview(step: Extract<Step, { kind: 'tool' }>, t: T, tn: TN, empty: string): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let input: any = {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let output: any = null;
  try {
    input = JSON.parse(step.input);
  } catch {}
  if (step.output) {
    try {
      output = JSON.parse(step.output);
    } catch {}
  }
  const err = output && typeof output.error === 'string' ? output.error : null;
  const q = typeof input.query === 'string' ? t('chat.tool.forQuery', { query: input.query }) : '';
  const page = (n: number) => t('chat.tool.onPage', { n });
  switch (step.name) {
    case 'searchLibrary':
    case 'searchPublic': {
      if (err) return err;
      const total = output?.total ?? 0;
      const more = output?.nextOffset != null;
      return `${tn('count.results', total)} ${q}${more ? `, ${page(Math.floor((input.offset ?? 0) / 16) + 1)}` : ''}`;
    }
    case 'searchSources': {
      if (err) return err;
      const n = output?.items?.length ?? 0;
      return `${tn('count.results', n)} ${q}, ${t('chat.tool.inSource', { source: output?.source ?? input.sourceId })}`;
    }
    case 'getSources': {
      return (output?.sources ?? []).map((s: { name: string }) => s.name).join(', ');
    }
    case 'getLibrary': {
      if (err) return err;
      const more = output?.nextOffset != null;
      return `${tn('count.results', output?.total ?? 0)}${more ? `, ${page(Math.floor((input.offset ?? 0) / 16) + 1)}` : ''}`;
    }
    default:
      return snippet(step.output || step.input, empty);
  }
}

function snippet(value: string, empty: string): string {
  try {
    const data = JSON.parse(value);
    if (typeof data.error === 'string') return data.error;
    if (typeof data.name === 'string') return data.name;
    if (data.total === 0) return empty;
    if (typeof data.items?.[0]?.name === 'string') return data.items[0].name;
    if (typeof data.added === 'string') return data.added;
  } catch {
    /* A stopped call carries a plain text status. */
  }
  return value;
}

/** Reflow token breaks locally: a real list or paragraph can occur in the
 * same stream as a split word. Leave the original text intact for export. */
function reasoningText(text: string) {
  const list = /^(?:[-*•]|\d+[.)])\s+\S/;
  const lines = text.split(/\r?\n/);
  let result = '';
  let previous = '';
  let blank = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      blank = true;
      continue;
    }
    const decimal = /\d\.$/.test(previous) && /^\d/.test(line);
    const paragraph = blank && !decimal && (/[.!?。！？]$/.test(previous) || list.test(previous));
    const continuation =
      decimal ||
      /^[,.:;!?%)\]”'’]/.test(line) ||
      /[(\[“]$/.test(previous) ||
      (/^s\b/.test(raw) && /[a-z0-9]$/.test(previous)) ||
      (/[A-Z]{2}$/.test(previous) && /^[A-Z]s\b/.test(raw));
    if (previous) {
      if (paragraph || (blank && list.test(line))) result += '\n\n';
      else if (list.test(line) && (list.test(previous) || previous.endsWith(':'))) result += '\n';
      else if (!continuation) result += ' ';
    }
    result += line;
    previous = line;
    blank = false;
  }
  return result
    .replace(/"([^"\n]*)"/g, (_, phrase: string) => `"${phrase.trim()}"`)
    .replace(/\b[\da-f]{8}-[\da-f -]{28,}\b/gi, (id) => {
      const joined = id.replaceAll(' ', '');
      return /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(joined) ? joined : id;
    });
}

function ActivityCard({
  icon,
  label,
  preview,
  open,
  pending,
  failed,
  children,
  footer,
}: {
  icon: LucideIcon;
  label: string;
  preview: string;
  open: boolean;
  pending?: boolean;
  failed?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  // Set the native disclosure only on phase boundaries, leaving manual toggles alone.
  useLayoutEffect(() => {
    if (disclosure.current) disclosure.current.open = open;
  }, [open]);
  return (
    <div
      className={cx(
        'min-w-0 rounded-[12px] border bg-card',
        failed ? 'border-danger/40' : 'border-line',
      )}
    >
      <details className="group" ref={disclosure}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-[12px] px-3 py-2 text-[13px] text-ink-2 hover:bg-raised group-open:rounded-b-none group-open:bg-raised group-open:text-ink group-open:hover:bg-raised">
          <Icon
            icon={pending ? LoaderCircle : icon}
            className={cx('size-4 shrink-0', pending && 'animate-spin', failed && 'text-danger')}
          />
          <span className="max-w-[55%] truncate font-mono text-ink">{label}</span>
          <span
            aria-hidden
            data-preview={preview}
            className="min-w-0 flex-1 truncate before:content-[attr(data-preview)] group-open:invisible"
          />
          <Icon icon={ChevronRight} className="size-4 shrink-0 group-open:rotate-90" />
        </summary>
        <div className="flex flex-col gap-2 border-t border-line p-3 text-[13px] leading-5 text-ink-2">
          {children}
        </div>
      </details>
      {footer}
    </div>
  );
}

function Activity({ step, decision }: { step: Step; decision?: ThreadAction }) {
  const { t, tn } = useI18n();
  if (step.kind === 'text')
    return (
      <div className="my-3 flex flex-col gap-2 text-[15px] leading-6">
        <Markdown text={step.text} />
      </div>
    );
  if (step.kind === 'reasoning') {
    const text = reasoningText(step.text);
    return (
      <ActivityCard
        icon={Brain}
        label={t('chat.thinking')}
        preview={text.slice(0, 160)}
        open={!!step.active}
        pending={step.active}
      >
        <div className="text-[14px] leading-6">
          <Markdown text={text} />
        </div>
      </ActivityCard>
    );
  }
  if (step.kind !== 'tool') return null;
  const pending = !step.output && !step.approve;
  return (
    <ActivityCard
      label={step.name}
      icon={step.failed ? TriangleAlert : step.approve ? Wrench : Check}
      open={!!step.approve}
      pending={pending}
      failed={step.failed}
      preview={toolPreview(step, t, tn, t('discover.noResults'))}
      footer={
        <>
          {decision && (
            <p className="px-3 pb-2 text-[13px] text-ink-2">{actionLabel(decision, t)}</p>
          )}
          {step.approve && (
            <div className="flex gap-2 p-3 pt-0">
              <Button variant="primary" onClick={() => step.approve?.(true)}>
                {t('chat.allow')}
              </Button>
              <Button onClick={() => step.approve?.(false)}>{t('chat.deny')}</Button>
            </div>
          )}
        </>
      }
    >
      <span>{t('chat.input')}</span>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-[12px]">
        {pretty(step.input)}
      </pre>
      {step.output && (
        <>
          <span>{t('chat.output')}</span>
          <pre
            className={cx(
              'max-h-80 overflow-auto whitespace-pre-wrap text-[12px]',
              step.failed && 'text-danger',
            )}
          >
            {pretty(step.output)}
          </pre>
        </>
      )}
    </ActivityCard>
  );
}

export const Timeline = memo(function Timeline({
  turn,
  prefs,
  actions,
}: {
  turn: Turn;
  prefs: Preferences;
  actions: ThreadAction[];
}) {
  const { t } = useI18n();
  return (
    <article className="flex min-w-0 flex-col gap-5 [overflow-wrap:anywhere]">
      <p className="max-w-[85%] self-end rounded-[16px] rounded-br-[4px] bg-raised px-4 py-3 text-[15px] leading-6 whitespace-pre-wrap">
        {turn.question}
      </p>
      <div className="flex min-w-0 gap-3">
        <Icon icon={Sparkles} className="mt-1 size-5 shrink-0 text-ink-2" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {turn.steps.map((step, i) => {
            // One pass, in stream order: a text phase between two tool calls stays between them.
            if (step.kind === 'reasoning' && !prefs.thoughts) return null;
            if (step.kind === 'tool' && !prefs.tools && !step.failed && !step.approve) return null;
            return (
              <Activity
                key={i}
                step={step}
                decision={actions.find((a) => 'step' in a && a.step === i)}
              />
            );
          })}
          {turn.busy && !turn.steps.some((s) => s.kind === 'tool' && s.approve) && (
            <div role="status" className="flex items-center gap-2 py-1 text-[13px] text-ink-2">
              <Icon icon={LoaderCircle} className="size-4 animate-spin" />
              {t('chat.working')}
            </div>
          )}
          {turn.error && (
            <p role="alert" className="whitespace-pre-wrap text-[14px] leading-6 text-danger">
              {turn.error}
            </p>
          )}
          {turn.stopped && (
            <p role="status" className="text-[13px] text-ink-2">
              {t('chat.stopped')}
            </p>
          )}
        </div>
      </div>
    </article>
  );
});
