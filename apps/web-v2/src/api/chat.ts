import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  AiProviders,
  AssistantMessage,
  AssistantReply,
  Me,
  SetAiProviderRequest,
} from '@dnd/shared';
import { api } from './client';

const integrationKey = (me: Me) => ['assistant', me.id, me.aiEnabled];
export function useIntegrations(me: Me) {
  const query = useQuery({
    queryKey: integrationKey(me),
    queryFn: ({ signal }) => api<AiProviders>('/api/ai', { signal }),
    enabled: me.aiEnabled,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return { query };
}

/** One mutation observer per card. Omit body for a read-only connection check. */
export function useIntegrationChange(me: Me) {
  const qc = useQueryClient();
  const key = integrationKey(me);
  return useMutation({
    mutationFn: async ({
      provider,
      body,
    }: {
      provider: string;
      body?: SetAiProviderRequest | null;
    }) => {
      if (body !== undefined)
        await api(
          `/api/ai/${provider}`,
          body ? { method: 'PUT', json: body } : { method: 'DELETE' },
        );
      if (body === null) return null;
      const current = qc
        .getQueryData<AiProviders>(key)
        ?.providers.find((p) => p.provider === provider);
      if (current && body?.defaultModel !== undefined && Object.keys(body).length === 1)
        return { ...current, defaultModel: body.defaultModel };
      const result = await api<AiProviders>(`/api/ai?provider=${encodeURIComponent(provider)}`);
      return result.providers[0] ?? null;
    },
    onSuccess: (next, { provider }) =>
      qc.setQueryData<AiProviders>(key, (old) => {
        const providers = old?.providers ?? [];
        if (!next) return { providers: providers.filter((p) => p.provider !== provider) };
        return {
          providers: providers.some((p) => p.provider === provider)
            ? providers.map((p) => (p.provider === provider ? next : p))
            : [...providers, next],
        };
      }),
  });
}

export async function streamTurn(
  provider: string,
  model: string,
  messages: AssistantMessage[],
  signal: AbortSignal,
  onText: (kind: 'reasoning' | 'text', text: string) => void,
): Promise<AssistantReply> {
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider, model, messages }),
  });
  if (!response.ok || !response.body)
    throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error('Assistant stream interrupted before completion');
      const lines = (pending + value).split('\n');
      pending = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const event = JSON.parse(line.slice(5));
        if (event.error) throw new Error(event.error);
        if (event.reasoning) onText('reasoning', event.reasoning);
        if (event.delta) onText('text', event.delta);
        if (event.reply) return event.reply;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
