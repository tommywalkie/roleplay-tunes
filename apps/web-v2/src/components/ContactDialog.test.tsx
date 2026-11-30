/**
 * `ContactDialog` reads `window.__CONTACT_FORM__` once at module load. The server writes it
 * in production and in development (`GET /api/settings/contact.js`); nothing sets it under
 * test, so the form is off unless a case stubs the global. Each case resets the module
 * registry and imports the dialog and the provider it needs from that fresh graph, so they
 * share one copy of the i18n context.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

type ContactModule = typeof import('./ContactDialog');
type I18nModule = typeof import('../i18n');

interface Call {
  url: string;
  method: string;
  body: unknown;
}

/** Loads the dialog with the server's answer stubbed, as the script in `index.html` sets it. */
async function load(mode: 'off' | 'on'): Promise<{ contact: ContactModule; i18n: I18nModule }> {
  vi.resetModules();
  vi.stubGlobal('__CONTACT_FORM__', { mode });
  const contact = await import('./ContactDialog');
  const i18n = await import('../i18n');
  return { contact, i18n };
}

function renderDialog(
  ContactDialog: ContactModule['ContactDialog'],
  I18nProvider: I18nModule['I18nProvider'],
  me?: { name: string; email: string },
) {
  render(
    <I18nProvider initial="en">
      <ContactDialog me={me} onClose={vi.fn()} />
    </I18nProvider>,
  );
  return userEvent.setup();
}

/** Answers every URL with the given response (204 by default) and records the call. */
function stubFetch(respond: () => Response = () => new Response(null, { status: 204 })) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (...[url, init]: [url: string, init?: RequestInit]) => {
      calls.push({
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      return respond();
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ContactDialog with the form off', () => {
  it('does not enable the form when the server says off', async () => {
    const { contact } = await load('off');
    expect(contact.CONTACT_FORM_ENABLED).toBe(false);
  });

  it('is off when the server injected nothing at all', async () => {
    vi.resetModules();
    const contact = await import('./ContactDialog');
    expect(contact.CONTACT_FORM_ENABLED).toBe(false);
  });
});

describe('ContactDialog with the form on', () => {
  it('fills in a signed-in user and posts the message, then says it was sent', async () => {
    const { contact, i18n } = await load('on');
    expect(contact.CONTACT_FORM_ENABLED).toBe(true);
    const calls = stubFetch();
    const user = renderDialog(contact.ContactDialog, i18n.I18nProvider, {
      name: 'Ada Lovelace',
      email: 'ada@example.com',
    });

    await user.type(screen.getByLabelText('Message'), 'The tavern loop is perfect.');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Message sent')).toBeInTheDocument();
    await waitFor(() =>
      expect(calls).toContainEqual({
        url: '/api/contact',
        method: 'POST',
        body: {
          name: 'Ada Lovelace',
          email: 'ada@example.com',
          message: 'The tavern loop is perfect.',
          _honeypot: '',
        },
      }),
    );
  });

  it('refuses to post an incomplete form and explains why', async () => {
    const { contact, i18n } = await load('on');
    const calls = stubFetch();
    const user = renderDialog(contact.ContactDialog, i18n.I18nProvider);

    await user.type(screen.getByLabelText('Message'), 'A message, but no name or email');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Fill in this field')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('says the message could not be sent when the mail server failed, and keeps the form', async () => {
    const { contact, i18n } = await load('on');
    const calls = stubFetch(
      () =>
        new Response(
          JSON.stringify({ error: { code: 'mail_failed', message: 'The message could not be sent' } }),
          { status: 502, headers: { 'content-type': 'application/json' } },
        ),
    );
    const user = renderDialog(contact.ContactDialog, i18n.I18nProvider, {
      name: 'Ada Lovelace',
      email: 'ada@example.com',
    });

    await user.type(screen.getByLabelText('Message'), 'The tavern loop is perfect.');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The message could not be sent, try again later',
    );
    expect(calls).toHaveLength(1);
    expect(screen.queryByText('Message sent')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Message')).toHaveValue('The tavern loop is perfect.');
  });
});
