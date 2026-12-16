import type { AssistantMessage, SavedThread, ThreadAction } from '@dnd/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { streamTurn } from '../api/chat';
import { api, ApiError } from '../api/client';
import { usePlayer } from '../audio/player';
import { usePreviews } from '../audio/previews';
import { useI18n } from '../i18n';
import { permissionOf, requiresApproval, sourceMode, type Preferences } from './AssistantSettings';
import { executeTool, parseCommand } from './tools';
import type { Step, Turn } from './Timeline';

function failure(e: unknown) {
  if (e instanceof ApiError)
    return `${e.status} ${e.code}: ${e.message}${e.fields ? ' ' + JSON.stringify(e.fields) : ''}`;
  return e instanceof Error ? e.message : String(e);
}

export function useAssistant(prefs: Preferences, enabled: boolean, refresh: () => void) {
  const { t, locale } = useI18n();
  const player = usePlayer();
  const previews = usePreviews();
  const qc = useQueryClient();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [actions, setActions] = useState<ThreadAction[]>([]);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const thread = useRef({ id: '', revision: 0 });
  const queue = useRef(Promise.resolve());
  function persist(history: Turn[], events: ThreadAction[]) {
    if (!history.length) return;
    const target = thread.current;
    if (!target.id) target.id = crypto.randomUUID();
    setSaving(true);
    const write = queue.current
      .then(async () => {
        const { revision } = await api<{ revision: number }>(`/api/ai/threads/${target.id}`, {
          method: 'PUT',
          json: { revision: target.revision, turns: history, actions: events },
        });
        target.revision = revision;
        setSaveError('');
      })
      .catch((error: unknown) => {
        setSaveError(
          error instanceof ApiError && error.status === 409 ? t('chat.conflict') : failure(error),
        );
      });
    queue.current = write;
    void write.then(() => {
      if (queue.current === write) setSaving(false);
    });
  }
  function load(saved?: SavedThread) {
    if (active.current || saving) return;
    thread.current = { id: saved?.id ?? '', revision: saved?.revision ?? 0 };
    setTurns(saved?.turns ?? []);
    // A brand-new thread starts with a plain "new conversation" marker; the first sent
    // turn replaces it with one that names the chosen provider and model.
    setActions(
      saved?.actions ?? [{ kind: 'start', turn: 0, at: new Date().toISOString() }],
    );
    setSaveError('');
  }
  function changeModel(
    next: { provider: string; model: string },
    from?: { provider: string; model: string },
  ) {
    if (active.current || (from?.model === next.model && from.provider === next.provider)) return;
    const updated: ThreadAction[] = [
      ...actions,
      { kind: 'model', turn: turns.length, at: new Date().toISOString(), from, ...next },
    ];
    setActions(updated);
    persist(turns, updated);
  }
  const active = useRef<AbortController | null>(null);
  const preferences = useRef(prefs);
  preferences.current = prefs;
  const stop = () => active.current?.abort('user');
  useEffect(() => () => active.current?.abort(), [enabled]);
  const pendingApprove = useRef<{ approve: (ok: boolean) => void; messages: AssistantMessage[] } | null>(null);

  async function send(question: string, provider: string, model: string) {
    if (!enabled || !question.trim()) return;
    // A message sent while a permission prompt is pending dismisses the prompt (declines the
    // action) and joins the CURRENT turn as a user message — no new turn is started.
    if (active.current) {
      if (pendingApprove.current) {
        pendingApprove.current.messages.push({ role: 'user', content: question.trim() });
        pendingApprove.current.approve(false);
        pendingApprove.current = null;
      }
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const messages: AssistantMessage[] = [];
    for (const turn of turns) {
      messages.push({ role: 'user', content: turn.question });
      // Replay tool calls and their results so the model can reuse them across turns.
      let pending: Extract<Step, { kind: 'tool' }>[] = [];
      const flush = () => {
        if (!pending.length) return;
        messages.push({
          role: 'assistant',
          content: '',
          tool_calls: pending.map((s) => ({
            id: s.id,
            type: 'function' as const,
            function: { name: s.name, arguments: s.input },
          })),
        });
        for (const s of pending)
          messages.push({ role: 'tool', name: s.name, tool_call_id: s.id, content: s.output ?? '' });
        pending = [];
      };
      for (const step of turn.steps) {
        if (step.kind === 'tool') pending.push(step);
        else if (step.kind === 'text') {
          flush();
          messages.push({ role: 'assistant', content: step.text });
        }
      }
      flush();
    }
    messages.push({ role: 'user', content: question });
    const steps: Step[] = [];
    const events: ThreadAction[] = [...actions.filter((a) => a.kind !== 'start')];
    // The first turn opens the thread: a start marker naming the model, unless the user
    // already picked one (that pick is a from-less model action, shown the same way).
    if (
      !turns.length &&
      !events.some((a) => a.kind === 'model' && a.turn === 0 && !a.from)
    )
      events.push({ kind: 'start', turn: 0, at: new Date().toISOString(), provider, model });
    function record(action: ThreadAction) {
      events.push(action);
      setActions([...events]);
    }
    const turn = { question, provider, model, busy: true };
    setTurns([...turns, { ...turn, steps: [] }]);
    function publish(patch: Partial<Turn> = {}) {
      const next = { ...turn, steps: [...steps], ...patch };
      setTurns((previous) => [...previous.slice(0, -1), next]);
      if (!next.busy) persist([...turns, next], events);
    }
    function finishPhase() {
      const last = steps.at(-1);
      if (last?.kind === 'reasoning') steps[steps.length - 1] = { ...last, active: false };
    }
    // Hard per-turn caps, enforced here rather than in the prompt (see the tool loop).
    let batchUsed: { library: boolean; public: boolean } | null = null;
    let searchCount = 0;
    try {
      for (;;) {
        signal.throwIfAborted();
        const reply = await streamTurn(provider, model, messages, signal, (kind, text) => {
          const last = steps.at(-1);
          if (last?.kind === kind) steps[steps.length - 1] = { ...last, text: last.text + text };
          else {
            finishPhase();
            steps.push({ kind, text, active: true });
          }
          publish();
        });
        signal.throwIfAborted();
        finishPhase();
        if (!reply.tool_calls?.length) {
          publish({ busy: false });
          return;
        }
        messages.push(reply);
        batchUsed ??= { library: false, public: false };
        for (const call of reply.tool_calls) {
          signal.throwIfAborted();
          const { name, arguments: input } = call.function;
          const row = { kind: 'tool' as const, id: call.id, name, input };
          const index = steps.push(row) - 1;
          if (name === 'batchSearchLibrary' || name === 'batchSearchPublic') {
            const which = name === 'batchSearchLibrary' ? 'library' : 'public';
            if (batchUsed[which]) {
              const output = '{"error":"One batch search per library per turn is enough. Run searchLibrary or searchPublic only on the queries that had results."}';
              steps[index] = { ...row, output, failed: true };
              publish();
              messages.push({ role: 'tool', tool_call_id: call.id, name, content: output });
              continue;
            }
            batchUsed[which] = true;
          } else if (name === 'searchLibrary' || name === 'searchPublic') {
            searchCount++;
            if (searchCount > 3) {
              const output = '{"error":"Search budget for this turn is used (3 searches). Work with what you found, or ask the user a focused question."}';
              steps[index] = { ...row, output, failed: true };
              publish();
              messages.push({ role: 'tool', tool_call_id: call.id, name, content: output });
              continue;
            }
          }
          publish();
          let result: unknown;
          try {
            const command = parseCommand(name, input);
            const prefs = preferences.current;
            const sourceId = 'sourceId' in command.args ? String(command.args.sourceId) : undefined;
            if (
              permissionOf(prefs, command.name) === 'deny' ||
              (sourceId !== undefined && sourceMode(prefs, sourceId) === 'deny')
            )
              throw new Error('Refused by the assistant permissions.');
            if (requiresApproval(prefs, command.name) || (sourceId !== undefined && sourceMode(prefs, sourceId) === 'ask')) {
              const approved = await new Promise<boolean>((resolve) => {
                const cancel = () => resolve(false);
                signal.addEventListener('abort', cancel, { once: true });
                pendingApprove.current = {
                  messages,
                  approve: (ok) => {
                    pendingApprove.current = null;
                    signal.removeEventListener('abort', cancel);
                    record({
                      kind: ok ? 'approve' : 'decline',
                      turn: turns.length,
                      step: index,
                      at: new Date().toISOString(),
                    });
                    resolve(ok);
                  },
                };
                steps[index] = { ...row, approve: pendingApprove.current.approve };
                publish();
              });
              steps[index] = row;
              publish();
              if (!approved) throw new Error('User declined. Do not retry this action.');
            }
            // An approved "ask first" source runs this once, as if set to auto.
            const effective =
              sourceId !== undefined && sourceMode(prefs, sourceId) === 'ask'
                ? { ...prefs, sources: { ...prefs.sources, [sourceId]: 'auto' as const } }
                : prefs;
            result = await executeTool(command, player, qc, signal, previews, effective, locale);
          } catch (e) {
            result = { error: failure(e) };
          }
          signal.throwIfAborted();
          const output = JSON.stringify(result);
          steps[index] = {
            ...row,
            output,
            failed: !!result && typeof result === 'object' && 'error' in result,
          };
          publish();
          messages.push({ role: 'tool', name, tool_call_id: call.id, content: output });
        }
      }
    } catch (e) {
      if (signal.reason === 'user')
        record({ kind: 'stop', turn: turns.length, at: new Date().toISOString() });
      finishPhase();
      const last = steps.at(-1);
      if (last?.kind === 'tool' && !last.output)
        steps[steps.length - 1] = { ...last, approve: undefined, output: t('chat.stopped') };
      publish(signal.aborted ? { busy: false, stopped: true } : { busy: false, error: failure(e) });
      if (!signal.aborted) refresh();
    } finally {
      active.current = null;
    }
  }
  return {
    threadId: thread.current.id,
    turns,
    actions,
    busy: !!turns.at(-1)?.busy,
    awaitingApproval:
      !!turns.at(-1)?.busy && (turns.at(-1)?.steps ?? []).some((s) => s.kind === 'tool' && !!s.approve),
    stop,
    send,
    changeModel,
    load,
    saving,
    saveError,
    retry: () => persist(turns, actions),
  };
}
