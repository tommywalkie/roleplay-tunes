import type { Limits, Locale } from '@dnd/shared';

import { lazy, Suspense, useState, type ReactNode } from 'react';

import { LANGUAGE_MANIFESTS, SUPPORTED_LOCALES } from '../i18n/manifests';

import {
  useAdminSettings,
  useSetDefaultLimits,
  useSetLanguages,
} from '../api/admin';

import { fromLimitInputs, LimitFields, toLimitInputs } from '../components/LimitFields';

import { Page, QueryGate } from '../components/Page';

import { Button, ErrorNote } from '../components/ui';

import { useI18n } from '../i18n';

/** The rules editor pulls in a whole rich-text engine: only this page needs it. */
const RulesCard = lazy(() =>
  import('../editors/RulesCard').then((module) => ({ default: module.RulesCard })),
);

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-[16px] border border-line bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-[13px] leading-5 text-ink-2">{title}</h2>
        {hint && <p className="text-[13px] leading-5 text-ink-3">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function DefaultsCard({ defaults }: { defaults: Limits }) {
  const { t, errorText } = useI18n();
  const save = useSetDefaultLimits();
  const [inputs, setInputs] = useState(() => toLimitInputs(defaults));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = fromLimitInputs(inputs);
    // A default cannot be "none": an emptied field keeps its current value.
    const limits = { ...defaults };
    for (const key of Object.keys(limits) as (keyof Limits)[]) limits[key] = parsed[key] ?? defaults[key];

    setInputs(toLimitInputs(limits));
    save.mutate(limits);
  };

  return (
    <Card title={t('admin.defaults')} hint={t('admin.defaults.hint')}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.error && <ErrorNote>{errorText(save.error)}</ErrorNote>}
        <LimitFields value={inputs} onChange={setInputs} />
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" busy={save.isPending}>
            {t('common.save')}
          </Button>
          <span className="text-[13px] leading-5 text-ink-3" role="status">
            {save.isSuccess && t('admin.defaults.saved')}
          </span>
        </div>
      </form>
    </Card>
  );
}

/**
 * The languages the server rules can be written in. Every known language is listed with its
 * state from the manifests; the checkboxes choose which ones the rules editor offers.
 */
function LanguagesCard({ languages }: { languages: Locale[] | undefined }) {
  const { t, errorText } = useI18n();
  const save = useSetLanguages();
  const [draft, setDraft] = useState<Locale[] | null>(null);
  const current = draft ?? languages ?? [];

  const toggle = (code: Locale) =>
    setDraft(
      current.includes(code) ? current.filter((l) => l !== code) : [...current, code],
    );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (current.length === 0) return;
    save.mutate(current, { onSuccess: () => setDraft(null) });
  };

  return (
    <Card title={t('admin.languages')} hint={t('admin.languages.hint')}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.error && <ErrorNote>{errorText(save.error)}</ErrorNote>}
        <ul className="flex flex-col">
          {LANGUAGE_MANIFESTS.filter((m) =>
            (SUPPORTED_LOCALES as readonly string[]).includes(m.code),
          ).map((manifest) => {
            const on = current.includes(manifest.code as Locale);
            return (
              <li key={manifest.code} className="border-t border-line first:border-t-0">
                <label
                  className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-[14px] leading-5"
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(manifest.code as Locale)}
                    aria-label={t('admin.languages.toggle', { name: manifest.name })}
                    className="size-4 shrink-0 accent-current"
                  />
                  <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                    <span className="truncate font-medium">{manifest.name}</span>
                    <span className="font-mono text-[12px] leading-4 text-ink-3">
                      {manifest.code}
                    </span>
                  </span>
                  {!manifest.supported && (
                    <span className="shrink-0 text-[12px] leading-4 text-ink-3">
                      {manifest.planned
                        ? t('admin.languages.planned')
                        : t('translations.level.not-supported')}
                    </span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-3">
          <Button
            type="submit"
            variant="primary"
            busy={save.isPending}
            disabled={draft === null || current.length === 0}
          >
            {t('common.save')}
          </Button>
          <span className="text-[13px] leading-5 text-ink-3" role="status">
            {save.isSuccess && draft === null && t('admin.languages.saved')}
          </span>
        </div>
      </form>
    </Card>
  );
}

/** The admin's rules page: server rules editor, rule languages, and default limits. */
export function AdminRulesPage() {
  const { t } = useI18n();
  const settings = useAdminSettings();

  return (
    <Page title={t('admin.rules.title')} parent={{ label: t('nav.admin'), to: '/admin' }}>
      <QueryGate
        loading={settings.isLoading}
        error={settings.error}
        onRetry={() => void settings.refetch()}
      >
        {settings.data && (
          <div className="flex max-w-[960px] flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <LanguagesCard languages={settings.data.languages} />
              <DefaultsCard defaults={settings.data.defaults} />
            </div>
            <Suspense fallback={null}>
              <RulesCard />
            </Suspense>
          </div>
        )}
      </QueryGate>
    </Page>
  );
}
