import type { Me } from '@dnd/shared';

import { ImageUp, Trash2 } from 'lucide-react';

import { useRef, useState, type FormEvent, type ReactNode } from 'react';

import { ApiError } from '../api/client';

import { useSetAvatar, useUpdateMe } from '../api/hooks';

import { Avatar } from '../components/Avatar';

import { Page } from '../components/Page';

import { Button, ErrorNote, Field, TextInput } from '../components/ui';

import { useI18n } from '../i18n';

function Card({ children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-[16px] border border-line bg-card p-5">
      {children}
    </section>
  );
}

/**
 * The profile picture: shown on Profile and beside what the user shares. A pick uploads at
 * once (the server crops it square); removing it goes back to the initials.
 */
function AvatarForm({ me }: { me: Me }) {
  const { t, errorText } = useI18n();
  const avatar = useSetAvatar();
  const input = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <span className="self-start text-[13px] leading-5 text-ink-2">{t('settings.avatar')}</span>
      <Avatar name={me.name} url={me.avatarUrl} className="size-24 text-[32px] leading-10 text-ink" />
      {/* Wraps rather than cuts when both buttons do not fit under the picture. */}
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          icon={ImageUp}
          busy={avatar.isPending}
          onClick={() => input.current?.click()}
        >
          {t('settings.avatar.choose')}
        </Button>
        {me.avatarUrl && (
          <Button
            variant="ghost"
            icon={Trash2}
            disabled={avatar.isPending}
            onClick={() => avatar.mutate(null)}
          >
            {t('settings.avatar.remove')}
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) avatar.mutate(file);
        }}
      />
      <p className="max-w-[40ch] text-[13px] leading-5 text-ink-3">{t('settings.avatar.hint')}</p>
      {avatar.error && <ErrorNote>{errorText(avatar.error)}</ErrorNote>}
    </div>
  );
}

/** The pseudonym others see on what the user shares, with its own save button. */
function NameForm({ me }: { me: Me }) {
  const { t, errorText } = useI18n();
  const update = useUpdateMe();
  const [name, setName] = useState(me.name);
  const trimmed = name.trim();
  const changed = trimmed !== me.name && trimmed.length > 0;
  const fields = update.error instanceof ApiError ? update.error.fields : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (changed) update.mutate({ name: trimmed });
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      {update.error && !fields?.name && <ErrorNote>{errorText(update.error)}</ErrorNote>}
      <Field label={t('login.name')} hint={t('login.name.hint')} error={fields?.name}>
        {(id) => (
          <div className="flex gap-2">
            <TextInput
              id={id}
              value={name}
              maxLength={100}
              autoComplete="nickname"
              onChange={(e) => {
                setName(e.target.value);
                update.reset();
              }}
            />
            <Button type="submit" busy={update.isPending} disabled={!changed}>
              {t('common.save')}
            </Button>
          </div>
        )}
      </Field>
      <p className="h-5 text-[13px] leading-5 text-ink-3" role="status">
        {update.isSuccess && !changed ? t('settings.nameSaved') : ''}
      </p>
    </form>
  );
}

/** The profile page: the account's own picture and pseudonym. The profile header is in the Menu. */
export function MenuProfilePage({ me }: { me: Me }) {
  const { t } = useI18n();

  return (
    <Page title={t('profile.title')} parent={{ label: t('nav.menu'), to: '/menu' }}>
      <div className="mx-auto flex w-full max-w-[560px] animate-enter flex-col gap-6 px-4 pb-10 pt-6 md:px-8 md:pt-8">
        <Card>
          <AvatarForm me={me} />
          <hr className="border-line" />
          <NameForm me={me} />
        </Card>
      </div>
    </Page>
  );
}
