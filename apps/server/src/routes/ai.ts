import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { aiProviderId, setAiProviderSchema } from '@dnd/shared';
import { requireUser } from '../auth.js';
import { integrations, probe, updateIntegration } from '../ai.js';
import { forbidden, parse } from '../errors.js';

export function aiRoutes(app: FastifyInstance) {
  app.get(
    '/api/ai',
    {
      schema: {
        tags: ['ai'],
        summary: 'Check personal integrations without generating text',
        querystring: { type: 'object', properties: { provider: { type: 'string' } } },
      },
    },
    async (request, reply) => {
      const user = await requireUser(request);
      const { provider } = parse(z.object({ provider: aiProviderId.optional() }), request.query);
      const selected = integrations(user.id).filter((p) => !provider || p.provider === provider);
      reply.header('cache-control', 'no-store');
      const providers = await Promise.all(
        selected.map(async (p) => {
          const { secret, ...settings } = p;
          const result = { ...settings, hasApiKey: !!secret };
          try {
            return { ...result, models: user.aiEnabled ? await probe(user.id, p) : [] };
          } catch (e) {
            return { ...result, models: [], error: String(e) };
          }
        }),
      );
      return { providers };
    },
  );
  for (const method of ['PUT', 'DELETE'] as const) {
    app.route<{ Params: { provider: string } }>({
      method,
      url: '/api/ai/:provider',
      schema: {
        tags: ['ai'],
        summary:
          method === 'PUT' ? 'Configure a personal integration' : 'Remove a personal integration',
        params: { type: 'object', properties: { provider: { type: 'string' } } },
        ...(method === 'PUT'
          ? {
              body: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  baseUrl: { type: 'string' },
                  apiKey: { type: 'string' },
                  enabled: { type: 'boolean' },
                  defaultModel: { type: 'string', nullable: true },
                },
              },
            }
          : {}),
      },
      async handler(request, reply) {
        const user = await requireUser(request);
        if (!user.aiEnabled) throw forbidden('Assistant is disabled');
        updateIntegration(
          user.id,
          parse(aiProviderId, request.params.provider),
          method === 'PUT' ? parse(setAiProviderSchema, request.body) : null,
        );
        return reply.code(204).send();
      },
    });
  }
}
