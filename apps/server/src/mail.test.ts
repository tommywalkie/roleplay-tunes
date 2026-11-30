/**
 * The real SMTP sender, with nodemailer replaced: nothing here opens a connection. The
 * transport is kept in a module variable once built, so each test imports a fresh module.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SmtpSettings } from './config.js';

const { sendMail, createTransport } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const createTransport = vi.fn<(options: object) => { sendMail: typeof sendMail }>(() => ({
    sendMail,
  }));
  return { sendMail, createTransport };
});
vi.mock('nodemailer', () => ({ default: { createTransport } }));

const settings: SmtpSettings = {
  host: 'smtp.example.test',
  port: 587,
  secure: false,
  auth: { user: 'mailer', pass: 'secret' },
  from: 'noreply@example.test',
  to: 'owner@example.test',
};

const mail = {
  name: 'Ada\r\nBcc: victim@example.com',
  email: 'ada@example.com',
  message: 'The tavern sounds are lovely.',
};

async function freshMail() {
  vi.resetModules();
  return import('./mail.js');
}

beforeEach(() => {
  sendMail.mockReset().mockResolvedValue({ messageId: 'x' });
  createTransport.mockClear();
});

describe('sendContactMail', () => {
  it('builds a transport from the settings, requiring STARTTLS when signing in in clear', async () => {
    const { sendContactMail } = await freshMail();
    await sendContactMail(settings, mail);
    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.example.test',
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: 'mailer', pass: 'secret' },
      }),
    );
  });

  it('does not require STARTTLS on a TLS port, nor without a sign-in', async () => {
    const secure = await freshMail();
    await secure.sendContactMail({ ...settings, port: 465, secure: true }, mail);
    expect(createTransport).toHaveBeenLastCalledWith(
      expect.objectContaining({ port: 465, secure: true, requireTLS: false }),
    );

    const open = await freshMail();
    await open.sendContactMail({ ...settings, auth: null }, mail);
    expect(createTransport).toHaveBeenLastCalledWith(
      expect.objectContaining({ secure: false, requireTLS: false, auth: undefined }),
    );
  });

  it('keeps one transport for every message', async () => {
    const { sendContactMail } = await freshMail();
    await sendContactMail(settings, mail);
    await sendContactMail(settings, mail);
    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it('sends from SMTP_FROM to CONTACT_FORM_TO, with replies going to the writer', async () => {
    const { sendContactMail } = await freshMail();
    await sendContactMail(settings, mail);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const options = sendMail.mock.calls[0]![0];
    expect(options.from).toMatchObject({ address: 'noreply@example.test' });
    expect(options.to).toBe('owner@example.test');
    expect(options.replyTo).toMatchObject({ address: 'ada@example.com' });
    expect(options.replyTo.name).not.toMatch(/[\r\n]/);
    // The name is on one line: a line break would end the Subject header early.
    expect(options.subject).toContain('Ada Bcc: victim@example.com');
    expect(options.subject).not.toMatch(/[\r\n]/);
    expect(options.text).toContain('The tavern sounds are lovely.');
    expect(options.text).toContain('ada@example.com');
  });

  it('rejects when the mail server refuses the message', async () => {
    const { sendContactMail } = await freshMail();
    sendMail.mockRejectedValue(new Error('550 relay denied'));
    await expect(sendContactMail(settings, mail)).rejects.toThrow('550 relay denied');
  });

  it('goes back to the real sender after a test replaced it', async () => {
    const { sendContactMail, setMailSender } = await freshMail();
    const fake = vi.fn().mockResolvedValue(undefined);
    setMailSender(fake);
    await sendContactMail(settings, mail);
    expect(fake).toHaveBeenCalledWith(settings, mail);
    expect(sendMail).not.toHaveBeenCalled();

    setMailSender(null);
    await sendContactMail(settings, mail);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });
});
