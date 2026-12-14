import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { aiProviderId, assistantMessageSchema } from '@dnd/shared';
import { requireUser } from '../auth.js';
import { integrations, probe, providerRequest } from '../ai.js';
import { readTurn } from '../ai-chat.js';
import { AI_TOOLS, SYSTEM_PROMPT } from '../ai-tools.js';
import { AppError, forbidden, parse } from '../errors.js';
import { threadRoutes } from './threads.js';

const chatBody = z.object({
  provider: aiProviderId,
  model: z.string().min(1).max(200),
  messages: z.array(assistantMessageSchema).min(1),
});

export function chatRoutes(app: FastifyInstance) {
  threadRoutes(app);
  app.post(
    '/api/ai/chat',
    {
      schema: {
        tags: ['ai'],
        summary: 'Stream one Assistant turn, including tool requests',
        body: {
          type: 'object',
          required: ['messages', 'provider', 'model'],
          properties: {
            provider: { type: 'string' },
            model: { type: 'string' },
            messages: { type: 'array', items: { type: 'object' } },
          },
        },
        produces: ['text/event-stream'],
      },
    },
    async (request, reply) => {
      const user = await requireUser(request);
      if (!user.aiEnabled) throw forbidden('Assistant is disabled');
      const { provider, model, messages } = parse(chatBody, request.body);
      const p = integrations(user.id).find((item) => item.provider === provider && item.enabled);
      if (!p) throw new AppError(503, 'provider_error', 'Integration disabled or missing');
      const controller = new AbortController();
      reply.raw.once('close', () => controller.abort());
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
      const models = await probe(user.id, p, signal).catch((e) => {
        throw new AppError(503, 'provider_error', String(e));
      });
      if (!models.some((m) => m.id === model))
        throw new AppError(503, 'provider_error', 'Selected model is unavailable');
      reply.hijack();
      reply.raw.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        'x-accel-buffering': 'no',
      });
      const send = (event: unknown) => {
        if (!controller.signal.aborted) reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
      };
      try {
        const res = await providerRequest(user.id, p, 'chat/completions', signal, {
          model,
          stream: true,
          tools: AI_TOOLS,
          messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
          ...(provider === 'openrouter' ? { include_reasoning: true } : {}),
        });
        send({ reply: await readTurn(res, send) });
      } catch (e) {
        send({ error: String(e) });
      } finally {
        reply.raw.end();
      }
    },
  );
}
