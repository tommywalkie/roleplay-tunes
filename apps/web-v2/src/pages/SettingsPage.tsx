import type { Me } from '@dnd/shared';
import { useI18n } from '../i18n';
import { LanguageCard } from './SettingsPreferencesPage';
import { SettingsStoragePage } from './SettingsStoragePage';

export function SettingsPage({ me }: { me: Me }) {
  const { t } = useI18n();
  return (
    <SettingsStoragePage me={me} title={t('settings.title')}>
      <LanguageCard />
    </SettingsStoragePage>
  );
}
