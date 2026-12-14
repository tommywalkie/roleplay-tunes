import { describe, expect, it, vi } from 'vitest';
import { readTurn } from './ai-chat.js';
import { chatModels } from './ai.js';

function stream(...chunks: string[]) {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'text/event-stream' } });
}

const event = (data: unknown) => `data: ${JSON.stringify(data)}\r\n\r\n`;
const delta = (value: unknown) => event({ choices: [{ delta: value }] });
const done = 'data: [DONE]\r\n\r\n';

describe('readTurn', () => {
  it('reassembles fragmented tool arguments across split CRLF boundaries', async () => {
    const first = delta({ tool_calls: [{ index: 0, id: 'a', function: { name: 'search', arguments: '{"q":' } }] });
    const next = delta({ tool_calls: [{ index: 0, function: { arguments: '"rain"}' } }] });
    const res = stream(first.slice(0, -3), first.slice(-3) + next.slice(0, 12), next.slice(12) + done);
    expect((await readTurn(res, vi.fn())).tool_calls).toEqual([
      { id: 'a', type: 'function', function: { name: 'search', arguments: '{"q":"rain"}' } },
    ]);
  });

  it('emits reasoning separately from the assembled reply text', async () => {
    const emit = vi.fn();
    const res = stream(
      delta({ reasoning_content: 'plan', content: 'Hello' }),
      delta({ content: [{ type: 'thinking', thinking: [{ text: 'check' }] }, { type: 'text', text: '!' }] }),
      done,
    );
    expect(await readTurn(res, emit)).toEqual({ role: 'assistant', content: 'Hello!' });
    expect(emit.mock.calls.flat()).toEqual([
      { reasoning: 'plan' }, { delta: 'Hello' }, { reasoning: 'check' }, { delta: '!' },
    ]);
  });

  it.each([{ error: 'failed' }, { choices: [{ error: 'failed' }] }])('rejects embedded errors: %j', async (error) => {
    const res = stream(delta({ content: 'partial' }), event(error), done);
    await expect(readTurn(res, vi.fn())).rejects.toThrow('failed');
  });

  it('rejects a stream cut off before a finish reason or [DONE]', async () => {
    await expect(readTurn(stream(delta({ content: 'partial' })), vi.fn())).rejects.toThrow('disconnected');
  });
});

it('chatModels filters out non-text and non-tool models, deduplicates IDs and distinguishes shared names', () => {
  expect(chatModels([
    { id: 'a', name: 'Chat', supported_parameters: ['tools'] },
    { id: 'a', name: 'Chat' },
    { id: 'b', name: 'Chat', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
    { id: 'audio', architecture: { input_modalities: ['audio'] } },
    { id: 'art', architecture: { output_modalities: ['image'] } },
    { id: 'basic', supported_parameters: ['temperature'] },
    { id: 'plain', capabilities: { function_calling: false } },
    { id: 'legacy', capabilities: { completion_chat: false } },
    { id: 'vendor/embedding-v2' },
  ])).toEqual([{ id: 'a', name: 'Chat (a)' }, { id: 'b', name: 'Chat (b)' }]);
});
