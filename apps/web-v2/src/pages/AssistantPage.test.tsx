import type { ThreadAction } from '@dnd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { PlayerProvider } from '../audio/player';
import { I18nProvider } from '../i18n';
import { makeFakeEngine, makeMe } from '../test/fixtures';
import { AssistantPage } from './AssistantPage';

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(enabled = true) {
  const chat = vi.fn<(init: RequestInit) => Response>();
  let actions: ThreadAction[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/ai/chat') return chat(init);
    if (init?.method === 'PUT' && /^\/api\/ai\/threads\/[\da-f-]{36}$/i.test(url)) {
      actions = JSON.parse(String(init.body)).actions;
      return Response.json({ revision: 1 });
    }
    if (url === '/api/sounds' || url === '/api/mixes') return Response.json([]);
    if (url !== '/api/ai') throw new Error(`Unexpected request: ${url}`);
    return Response.json({
      providers: [
        {
          provider: 'mistral',
          name: 'Mistral',
          enabled,
          defaultModel: 'small',
          models: [
            { id: 'small', name: 'Small' },
            { id: 'large', name: 'Large' },
          ],
        },
      ],
    });
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider initial="en">
        <MemoryRouter>
          <PlayerProvider engine={makeFakeEngine().engine} sounds={[]} mixes={[]}>
            <AssistantPage me={makeMe({ aiEnabled: true })} />
          </PlayerProvider>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), chat, savedActions: () => actions };
}

it('hides the composer when the only provider is disabled', async () => {
  setup(false);
  await screen.findByText('Connect an integration to start chatting');
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
});

it('sends the chosen model and stops a streaming response', async () => {
  const { user, chat, savedActions } = setup();
  chat.mockImplementation(({ signal }) => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"delta":"Partial answer"}\n\n'));
        signal?.addEventListener('abort', () => controller.error(signal.reason));
      },
    });
    return new Response(stream);
  });
  await user.click(await screen.findByRole('button', { name: /Small/ }));
  await user.click(await screen.findByRole('button', { name: /Large/ }));
  await user.type(screen.getByRole('textbox'), 'Hello{Enter}');
  await screen.findByText('Partial answer');
  const [request] = chat.mock.calls[0];
  expect(JSON.parse(String(request.body))).toEqual({
    provider: 'mistral',
    model: 'large',
    messages: [{ role: 'user', content: 'Hello' }],
  });
  await user.click(screen.getByRole('button', { name: 'Stop response' }));
  expect(request.signal?.aborted).toBe(true);
  await screen.findByText('Response stopped');
  await waitFor(() => {
    expect(savedActions()).toContainEqual(expect.objectContaining({ kind: 'model', model: 'large' }));
    expect(savedActions()).toContainEqual(expect.objectContaining({ kind: 'stop' }));
  });
});

const sse = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`;

it('reaches the final answer after 13 successive getPlayer turns', async () => {
  const { user, chat } = setup();
  for (let i = 0; i < 13; i++) {
    const call = {
      id: `player-${i}`,
      type: 'function',
      function: { name: 'getPlayer', arguments: '{}' },
    };
    const reply = { role: 'assistant', content: '', tool_calls: [call] };
    chat.mockReturnValueOnce(new Response(sse({ reply })));
  }
  const content = 'Player checked';
  chat.mockReturnValueOnce(new Response(sse({ delta: content, reply: { role: 'assistant', content } })));
  await screen.findByRole('button', { name: /Small/ });
  await user.type(screen.getByRole('textbox'), 'Check player{Enter}');
  await screen.findByText(content);
  expect(chat).toHaveBeenCalledTimes(14);
});

it.each([
  {
    reasoning: 'Not much\n direct.\n Let me\n search\n more\n:\n “forest”,\n "\n\nnight\n"',
    expected: 'Not much direct. Let me search more: “forest”, "night"',
  },
  {
    reasoning:
      'The current layers are the two OSTs. I should replace\n them with real night\n forest\n sounds. ' +
      'Let me remove the two OST layers\n and\n start playing\n Crickets (calm\n)\n + Wind.',
    expected:
      'The current layers are the two OSTs. I should replace them with real night forest sounds. ' +
      'Let me remove the two OST layers and start playing Crickets (calm) + Wind.',
  },
])('streams reasoning open, auto-closes and allows reopening (%#)', async ({ reasoning, expected }) => {
  const { user, chat } = setup();
  const encoder = new TextEncoder();
  let finish!: () => void;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(sse({ reasoning })));
      finish = () => {
        const reply = { role: 'assistant', content: 'Done searching' };
        controller.enqueue(encoder.encode(sse({ delta: reply.content, reply })));
        controller.close();
      };
    },
  });
  chat.mockReturnValueOnce(new Response(stream));
  await screen.findByRole('button', { name: /Small/ });
  await user.type(screen.getByRole('textbox'), 'Find sounds{Enter}');
  const summary = await screen.findByText('Thinking');
  expect(summary.closest('details')).toHaveAttribute('open');
  finish();
  await screen.findByText('Done searching');
  expect(summary.closest('details')).not.toHaveAttribute('open');
  await user.click(summary);
  expect(screen.getByText(expected, { collapseWhitespace: false })).toBeVisible();
});

it('waits for approval and sends the real save failure back to the provider', async () => {
  const { user, chat, savedActions } = setup();
  const call = {
    id: 'save',
    type: 'function',
    function: { name: 'savePlayer', arguments: '{"name":"Rain"}' },
  };
  const reply = { role: 'assistant', content: '', tool_calls: [call] };
  const final = { delta: 'Nothing saved', reply: { role: 'assistant', content: 'Nothing saved' } };
  chat
    .mockReturnValueOnce(new Response(`data: ${JSON.stringify({ reply })}\n\n`))
    .mockReturnValueOnce(new Response(`data: ${JSON.stringify(final)}\n\n`));
  await screen.findByRole('button', { name: /Small/ });
  await user.type(screen.getByRole('textbox'), 'Save this{Enter}');
  const allow = await screen.findByRole('button', { name: 'Allow once' });
  expect(chat).toHaveBeenCalledTimes(1);
  await user.click(allow);
  await screen.findByText('Nothing saved');
  await waitFor(() => expect(savedActions()).toContainEqual(expect.objectContaining({ kind: 'approve' })));
  expect(JSON.parse(String(chat.mock.calls[1][0].body)).messages.at(-1)).toEqual({
    role: 'tool',
    name: 'savePlayer',
    tool_call_id: 'save',
    content: JSON.stringify({ error: 'No active layers to save' }),
  });
});
