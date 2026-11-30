/**
 * Outgoing mail: the contact form's messages, in `smtp` mode. One transport for the life of
 * the server, built from the SMTP_* settings the first time a message goes out.
 */
import nodemailer, { type Transporter } from 'nodemailer';
import { config, type SmtpSettings } from './config.js';

/** What the contact form hands over: already validated and trimmed. */
export interface ContactMail {
  name: string;
  email: string;
  message: string;
}

/** Sends one message through the configured server. Rejects when the server refuses it. */
export type MailSender = (settings: SmtpSettings, mail: ContactMail) => Promise<void>;

let transport: Transporter | null = null;

function transportFor(settings: SmtpSettings): Transporter {
  transport ??= nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    // On 587 and 25, refuse to send the password in clear: the server must offer STARTTLS.
    requireTLS: !settings.secure && settings.auth !== null,
    auth: settings.auth ?? undefined,
    // A contact form waits on this request: give up rather than hang.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transport;
}

/** No line breaks: they would end the Subject header early. */
const oneLine = (text: string) => text.replace(/[\r\n]+/g, ' ').trim();

const smtpSender: MailSender = async (settings, mail) => {
  const product = 'Roleplay Tunes';
  await transportFor(settings).sendMail({
    from: { name: product, address: settings.from },
    to: settings.to,
    // Answering the email answers the person who wrote, not the server's own address.
    replyTo: { name: oneLine(mail.name), address: mail.email },
    subject: `[${product}] ${oneLine(mail.name)}`,
    text:
      `${mail.message}\n\n` +
      `--\n${oneLine(mail.name)} <${mail.email}>\n` +
      `Sent from the contact form of ${config.publicUrl}\n`,
  });
};

let sender: MailSender = smtpSender;

/** Emails a contact message to CONTACT_FORM_TO. */
export function sendContactMail(settings: SmtpSettings, mail: ContactMail): Promise<void> {
  return sender(settings, mail);
}

/** Tests only: replaces the real sender, and gives it back with `null`. */
export function setMailSender(replacement: MailSender | null) {
  sender = replacement ?? smtpSender;
}
