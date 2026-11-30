import { randomUUID } from 'node:crypto';
import { contactSubmissionSchema } from '@dnd/shared';
import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { contactMessages } from '../db/schema.js';
import { AppError, notFound, parse } from '../errors.js';
import { sendContactMail } from '../mail.js';

/**
 * The contact form: the endpoint that takes a message, and the setting the web app reads.
 *
 * `POST /api/contact` keeps the message for the admin page (`local` mode) or emails it to
 * CONTACT_FORM_TO (`smtp` mode, nothing kept). With no contact form it answers "not found".
 *
 * `GET /api/settings/contact.js` hands the app the mode at runtime. The browser cannot read
 * the server's environment, and a build-time value would freeze the choice into the bundle,
 * so `index.html` loads this script before the app starts.
 */
export function contactRoutes(app: FastifyInstance) {
  app.post(
    '/api/contact',
    {
      // Stricter than the global limit: a person sends one or two, not dozens.
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
      schema: {
        tags: ['contact'],
        summary: 'Send a contact message',
        description:
          'Takes a message from the contact form: stored for the admin page in `local` mode, ' +
          'emailed to the server owner in `smtp` mode. A filled honeypot is quietly dropped, ' +
          'so a bot sees the same success a person does.',
        body: {
          type: 'object',
          required: ['name', 'email', 'message'],
          properties: {
            name: { type: 'string' },
            email: { type: 'string' },
            message: { type: 'string' },
            _honeypot: { type: 'string' },
          },
        },
        response: { 204: { type: 'null', description: 'Message accepted' } },
      },
    },
    async (request, reply) => {
      if (config.contactFormMode === 'off') throw notFound('Contact form');
      const body = parse(contactSubmissionSchema, request.body);
      // A filled honeypot is a bot: accept it, and keep or send nothing.
      if (body._honeypot !== '') return reply.code(204).send();
      if (config.smtp) {
        try {
          await sendContactMail(config.smtp, body);
        } catch (error) {
          request.log.error({ err: error }, 'contact message not sent');
          throw new AppError(502, 'mail_failed', 'The message could not be sent');
        }
      } else {
        db.insert(contactMessages)
          .values({
            id: randomUUID(),
            name: body.name,
            email: body.email,
            message: body.message,
            createdAt: new Date(),
            readAt: null,
          })
          .run();
      }
      return reply.code(204).send();
    },
  );

  app.get(
    '/api/settings/contact.js',
    // Not part of the JSON API: no schema, and nothing to show in the docs.
    { schema: { hide: true } },
    async (_request, reply) => {
      reply.header('content-type', 'text/javascript; charset=utf-8');
      // A restart must apply a change, so the page never keeps an old answer.
      reply.header('cache-control', 'no-cache');
      // Only whether there is a form: where the messages go stays on the server.
      return `window.__CONTACT_FORM__ = ${JSON.stringify({
        mode: config.contactFormMode === 'off' ? 'off' : 'on',
      })};\n`;
    },
  );
}
