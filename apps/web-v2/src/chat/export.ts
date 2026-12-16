import type { ThreadAction } from '@dnd/shared';
import type { I18n } from '../i18n';
import type { Turn } from './Timeline';

type Translate = I18n['t'];
export function actionLabel(action: ThreadAction, t: Translate) {
  switch (action.kind) {
    case 'start':
      return action.provider && action.model
        ? t('chat.newConversationModel', { model: action.model, provider: action.provider })
        : t('chat.newConversation');
    case 'model':
      // A model action without a previous choice opens the thread rather than changing model.
      return action.from
        ? t('chat.selectedModel', { model: action.model, provider: action.provider })
        : t('chat.newConversationModel', { model: action.model, provider: action.provider });
    case 'approve':
      return t('chat.approved');
    case 'decline':
      return t('chat.declined');
    case 'stop':
      return t('chat.interrupted');
  }
}

function fence(value: string, language = '') {
  let length = 3;
  for (const run of value.matchAll(/`+/g)) length = Math.max(length, run[0].length + 1);
  const ticks = '`'.repeat(length);
  return `${ticks}${language}\n${value}\n${ticks}`;
}

function validJSON(value: string) {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

/** Only fence complete JSON objects/arrays. Match delimiters outside quoted
 * strings, then require a strict parse of the entire candidate, never a repair. */
export function thoughtMarkdown(text: string) {
  // Do not nest fences or trust a language tag supplied by the model.
  const parts = text.split(/(^[ \t]*```[^\n]*\n[\s\S]*?^\s*```[ \t]*$)/gm);
  return parts
    .map((part, i) => {
      if (i % 2 === 0) return inlineThought(part);
      const body = part.slice(part.indexOf('\n') + 1, part.lastIndexOf('```')).trim();
      return toolBlock(body);
    })
    .join('');
}

function inlineThought(text: string) {
  let start = 0,
    depth = 0,
    quoted = false,
    escaped = false,
    cursor = 0;
  const blocks: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!depth) {
      if (ch !== '{' && ch !== '[') continue;
      start = i;
      depth = 1;
      continue;
    }
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quoted && ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (ch === '{' || ch === '[') depth++;
    if (ch !== '}' && ch !== ']') continue;
    if (--depth) continue;
    const candidate = text.slice(start, i + 1);
    if (!validJSON(candidate) || text[i + 1] === '(' || text[start - 1] === '`') continue;
    blocks.push(text.slice(cursor, start), fence(candidate, 'json'));
    cursor = i + 1;
  }
  blocks.push(text.slice(cursor));
  return blocks.filter(Boolean).join('\n\n');
}

function toolBlock(value: string) {
  return fence(value, validJSON(value) ? 'json' : 'text');
}

export function threadMarkdown(turns: Turn[], actions: ThreadAction[]) {
  const sections = [`# ${turns[0]?.question.replace(/\s+/g, ' ').slice(0, 100) || 'Assistant'}`];
  function event(action: ThreadAction) {
    const label =
      action.kind === 'model'
        ? action.from
          ? `Selected ${action.model} on ${action.provider}`
          : `New conversation with ${action.model} on ${action.provider}`
        : action.kind === 'start'
          ? action.provider && action.model
            ? `New conversation with ${action.model} on ${action.provider}`
            : 'New conversation'
          : {
              stop: 'You stopped the response',
              approve: 'You approved this action',
              decline: 'You declined this action',
            }[action.kind];
    sections.push(`> ${action.at} ${label}`);
  }
  for (let i = 0; i <= turns.length; i++) {
    // Notifications only exist once the thread has at least one message.
    const events = turns.length ? actions.filter((a) => a.turn === i) : [];
    events.filter((a) => a.kind === 'model' || a.kind === 'start').forEach(event);
    const turn = turns[i];
    if (!turn) break;
    sections.push('## You', turn.question, '## Assistant', `${turn.provider} (${turn.model})`);
    turn.steps.forEach((step, index) => {
      if (step.kind === 'tool') {
        sections.push(`### ${step.name}`, 'Arguments', toolBlock(step.input));
        events.filter((a) => 'step' in a && a.step === index).forEach(event);
        if (step.output !== undefined) sections.push('Result', toolBlock(step.output));
      } else if (step.kind === 'reasoning')
        sections.push('### Thinking', thoughtMarkdown(step.text));
      else sections.push('### Answer', step.text);
    });
    const stopped = events.find((a) => a.kind === 'stop');
    if (stopped) event(stopped);
    else if (turn.stopped) sections.push('Response stopped');
    if (turn.error) sections.push(fence(turn.error, 'text'));
    if (turn.busy) sections.push('Working…');
  }
  return sections.join('\n\n') + '\n';
}

export function exportThread(format: 'json' | 'md', turns: Turn[], actions: ThreadAction[]) {
  const exportedAt = new Date().toISOString();
  const content =
    format === 'md'
      ? threadMarkdown(turns, actions)
      : JSON.stringify(
          { exportedAt, turns, actions },
          (key, value) => (key === 'approve' ? (value ? 'pending' : undefined) : value),
          2,
        );
  const link = document.createElement('a');
  const url = URL.createObjectURL(
    new Blob([content], {
      type: format === 'md' ? 'text/markdown;charset=utf-8' : 'application/json',
    }),
  );
  link.href = url;
  link.download = `assistant-thread-${exportedAt.replace(/[:.]/g, '-')}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
