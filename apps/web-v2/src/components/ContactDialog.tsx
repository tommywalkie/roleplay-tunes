import { CONTACT_MESSAGE_MAX } from '@dnd/shared';
import { CircleCheck, Send } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../api/client';
import { TextArea } from '../editors/Sharing';
import { useI18n } from '../i18n';
import { Dialog } from './Dialog';
import { Button, ErrorNote, Field, TextInput } from './ui';

/** What `GET /api/settings/contact.js` sets before the app starts. */
interface InjectedSettings {
  mode?: string;
}

declare global {
  interface Window {
    __CONTACT_FORM__?: InjectedSettings;
  }
}

const injected: InjectedSettings =
  typeof window === 'undefined' ? {} : (window.__CONTACT_FORM__ ?? {});

/**
 * False when the server has no contact form: the screens that offer it hide the entry. Where
 * the messages go (the admin page, or an email) is the server's business, not the app's.
 */
export const CONTACT_FORM_ENABLED = injected.mode === 'on';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The "message sent" words, shown in place once the server took the message. */
function SentBody() {
  const { t } = useI18n();
  return (
    <div role="status" className="flex flex-col items-start gap-3">
      <CircleCheck size={24} strokeWidth={1.5} aria-hidden className="text-ink-2" />
      <h3 className="text-[16px] leading-6 font-medium text-ink">{t('contact.sent.title')}</h3>
      <p className="text-[14px] leading-5 text-ink-2">{t('contact.sent.body')}</p>
    </div>
  );
}

/**
 * A message to whoever runs the app. The dialog posts it to this server (`POST /api/contact`),
 * which keeps it for the admin page or emails it on, as the server is set up; the page stays
 * put and the success shows in place.
 *
 * A signed-in user's name and email are filled in; they can change both.
 */
export function ContactDialog({
  me,
  onClose,
}: {
  me?: { name: string; email: string };
  onClose: () => void;
}) {
  const { t, errorText } = useI18n();
  const honeypot = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(me?.name ?? '');
  const [email, setEmail] = useState(me?.email ?? '');
  const [message, setMessage] = useState('');
  const [checked, setChecked] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const emailOk = EMAIL.test(email.trim());
  const complete = name.trim() !== '' && emailOk && message.trim() !== '';

  // Posted from script, so the dialog form does not validate: do it here, then send.
  const send = async () => {
    setChecked(true);
    if (!complete || sending) return;
    setSending(true);
    setFailure(null);
    try {
      await api('/api/contact', {
        method: 'POST',
        json: {
          name: name.trim(),
          email: email.trim(),
          message: message.trim(),
          _honeypot: honeypot.current?.value ?? '',
        },
      });
      setSent(true);
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <Dialog
        title={t('contact.title')}
        onClose={onClose}
        footer={
          <Button variant="primary" onClick={onClose} className="ml-auto">
            {t('common.close')}
          </Button>
        }
      >
        <SentBody />
      </Dialog>
    );
  }

  const error = (field: boolean) => (checked && field ? t('contact.required') : undefined);

  return (
    <Dialog
      title={t('contact.title')}
      onClose={onClose}
      onSubmit={() => void send()}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className="ml-auto">
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" icon={Send} busy={sending}>
            {t('contact.send')}
          </Button>
        </>
      }
    >
      <p className="text-[14px] leading-5 text-ink-2">{t('contact.intro')}</p>
      <Field label={t('contact.name')} error={error(name.trim() === '')}>
        {(id) => (
          <TextInput
            id={id}
            name="name"
            value={name}
            required
            maxLength={100}
            autoComplete="nickname"
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      <Field
        label={t('login.email')}
        hint={t('contact.emailHint')}
        error={checked && !emailOk ? t('contact.invalidEmail') : undefined}
      >
        {(id) => (
          <TextInput
            id={id}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            value={email}
            required
            maxLength={254}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <TextArea
        label={t('contact.message')}
        name="message"
        value={message}
        onChange={setMessage}
        maxLength={CONTACT_MESSAGE_MAX}
        required
        error={error(message.trim() === '')}
      />
      {failure && <ErrorNote>{failure}</ErrorNote>}
      {/* Left empty by people, filled by bots; the server reads it from the request body. */}
      <input
        ref={honeypot}
        type="text"
        name="_honeypot"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden
        style={{ display: 'none' }}
      />
    </Dialog>
  );
}
