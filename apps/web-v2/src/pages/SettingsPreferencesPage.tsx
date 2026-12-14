import type { Me } from '@dnd/shared';

import { Check, X } from 'lucide-react';
import { Link } from 'react-router';

import type { ReactNode } from 'react';

import { useSetAiEnabled } from '../api/hooks';

import { Page } from '../components/Page';

import { ErrorNote, Segmented, Select } from '../components/ui';

import { LOCALE_NAMES, LOCALES, useI18n, type Locale } from '../i18n';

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

/** The app's language, kept in the browser. */
export function LanguageCard() {
  const { t, locale, setLocale } = useI18n();
  return (
    <Card title={t('settings.language')}>
      <Select
        aria-label={t('settings.language')}
        value={locale}
        onChange={(e) => setLocale(e.target.value as Locale)}
        className="w-full"
      >
        {LOCALES.map((l) => (
          <option key={l} value={l}>
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </Select>
    </Card>
  );
}

/** The account switch is independent of its personal integrations. */
function AiCard({ me }: { me: Me }) {
  const { t, errorText } = useI18n();
  const setAi = useSetAiEnabled();
  const shown = setAi.isPending ? (setAi.variables?.enabled ?? me.aiEnabled) : me.aiEnabled;
  return (
    <Card title={t('settings.ai')} hint={t('settings.ai.hint')}>
      {setAi.error && <ErrorNote>{errorText(setAi.error)}</ErrorNote>}
      <fieldset disabled={setAi.isPending} className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <span className="text-[15px] font-medium">{t('settings.ai.toggle')}</span>
        <Segmented
          label={t('settings.ai.toggle')}
          value={shown ? 'on' : 'off'}
          onChange={(value) => {
            if ((value === 'on') !== shown) setAi.mutate({ enabled: value === 'on' });
          }}
          options={[
            { value: 'off', label: t('admin.plugins.disabled'), icon: X },
            { value: 'on', label: t('admin.plugins.enabled'), icon: Check },
          ]}
        />
      </fieldset>
      <p className="text-[13px] leading-5 text-ink-3">{t('settings.ai.description')}</p>
      {shown && (
        <Link className="text-[14px] underline underline-offset-4" to="/menu/settings/ai">
          {t('ai.title')}
        </Link>
      )}
    </Card>
  );
}

/** App preferences: language, and the Enable AI toggle. */
export function SettingsPreferencesPage({ me }: { me: Me }) {
  const { t } = useI18n();
  return (
    <Page title={t('settings.preferences.title')} parent={{ label: t('nav.menu'), to: '/menu' }}>
      <div className="grid max-w-[880px] grid-cols-1 gap-4 lg:grid-cols-2">
        <LanguageCard />
        <AiCard me={me} />
      </div>
    </Page>
  );
}
