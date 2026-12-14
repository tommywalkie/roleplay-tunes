import type { AssistantCall, AssistantReply } from '@dnd/shared';

interface Part {
  type?: string;
  text?: string;
  thinking?: Part[];
}
interface Delta {
  content?: string | Part[];
  reasoning?: string;
  reasoning_content?: string;
  reasoning_details?: { type: string; text?: string; summary?: string }[];
  tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
}
interface Chunk {
  error?: unknown;
  choices?: { delta?: Delta; message?: Delta; finish_reason?: string; error?: unknown }[];
}

/** One provider turn. A complete tool call is returned only after the stream terminates. */
export async function readTurn(
  res: Response,
  emit: (event: { delta?: string; reasoning?: string }) => void,
): Promise<AssistantReply> {
  const reply: AssistantReply = { role: 'assistant', content: '' };
  const calls = new Map<number, AssistantCall>();
  let finish = '';
  let ended = false;
  function consume(chunk: Chunk) {
    const choice = chunk.choices?.[0];
    const error = chunk.error ?? choice?.error;
    if (error) throw new Error(JSON.stringify(error));
    if (choice?.finish_reason) finish = choice.finish_reason;
    const d = choice?.delta ?? choice?.message;
    if (!d) return;
    if (d.reasoning_details) (reply.reasoning_details ??= []).push(...d.reasoning_details);
    const reasoning =
      d.reasoning ||
      d.reasoning_content ||
      d.reasoning_details?.map((p) => p.text ?? p.summary ?? '').join('');
    if (reasoning) emit({ reasoning });
    const parts = typeof d.content === 'string' ? [{ text: d.content }] : (d.content ?? []);
    for (const part of parts) {
      if (part.type === 'thinking')
        emit({ reasoning: part.thinking?.map((p) => p.text).join('') || part.text });
      else if (part.text) {
        reply.content += part.text;
        emit({ delta: part.text });
      }
    }
    d.tool_calls?.forEach((piece, i) => {
      const index = piece.index ?? i;
      const call = calls.get(index) ?? {
        id: '',
        type: 'function' as const,
        function: { name: '', arguments: '' },
      };
      if (piece.id) call.id = piece.id;
      if (piece.function?.name) call.function.name += piece.function.name;
      call.function.arguments += piece.function?.arguments ?? '';
      calls.set(index, call);
    });
  }
  if (res.headers.get('content-type')?.includes('application/json')) {
    consume((await res.json()) as Chunk);
    ended = true;
  } else {
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    let received = 0;
    try {
      while (!ended) {
        const { done, value } = await reader.read();
        received += value?.length ?? 0;
        if (received > 2_000_000) throw new Error('Provider stream exceeded the response limit');
        const lines = (buffer + (value ?? '')).split(/\r?\n/);
        buffer = done ? '' : lines.pop()!;
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') {
            ended = true;
            break;
          }
          if (data) consume(JSON.parse(data));
        }
        if (done) break;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }
  if (!ended && !finish) throw new Error('Provider stream disconnected before completion');
  if (finish && !['stop', 'tool_calls', 'function_call', 'end_turn'].includes(finish))
    throw new Error(`Provider stopped: ${finish}`);
  if (calls.size) {
    reply.tool_calls = [...calls.values()];
    if (
      new Set(reply.tool_calls.map((c) => c.id)).size !== calls.size ||
      reply.tool_calls.some((c) => !c.id || !c.function.name)
    )
      throw new Error('Provider returned missing or duplicate tool IDs or incomplete calls');
  } else if (!reply.content.trim())
    throw new Error(`Provider returned no text or tools (finish_reason: ${finish || 'missing'})`);
  return reply;
}
