import { assistantTools, type AssistantTool } from '@dnd/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { Dialog } from '../components/Dialog';
import { Check, X } from 'lucide-react';
import { Segmented, Select } from '../components/ui';
import { useI18n } from '../i18n';
import { writes } from './tools';

export interface Preferences {
  thoughts: boolean;
  tools: boolean;
  ask: Partial<Record<AssistantTool, boolean>>;
}
export const requiresApproval = (prefs: Preferences, name: AssistantTool) =>
  prefs.ask[name] ?? writes.has(name);
export function usePreferences(id: string) {
  const key = `assistant.preferences.${id}`;
  const [prefs, set] = useState<Preferences>(() => {
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (value?.ask && typeof value.ask === 'object') return value;
    } catch {
      /* Storage is optional. */
    }
    return { tools: true, thoughts: true, ask: {} };
  });
  return {
    prefs,
    change: (next: Preferences) => {
      set(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* Session only. */
      }
    },
  };
}

export function AssistantSettings({
  prefs,
  change,
  close,
}: ReturnType<typeof usePreferences> & { close: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog title={t('chat.settings')} onClose={close}>
      <div className="flex flex-col gap-4 text-[14px]">
        <Link to="/menu/settings/ai" className="underline underline-offset-4">
          {t('ai.title')}
        </Link>
        {(['thoughts', 'tools'] as const).map((key) => (
          <div key={key} className="flex items-center justify-between gap-3">
            <span>{t(key === 'thoughts' ? 'chat.showThoughts' : 'chat.showTools')}</span>
            <div className="shrink-0">
              <Segmented
                label={t(key === 'thoughts' ? 'chat.showThoughts' : 'chat.showTools')}
                value={prefs[key] ? 'on' : 'off'}
                onChange={(value) => change({ ...prefs, [key]: value === 'on' })}
                options={[
                  { value: 'off', label: t('admin.plugins.disabled'), icon: X },
                  { value: 'on', label: t('admin.plugins.enabled'), icon: Check },
                ]}
              />
            </div>
          </div>
        ))}
        <h3 className="border-t border-line pt-4 font-medium">{t('chat.permissions')}</h3>
        <div className="flex flex-col gap-2">
          {(Object.keys(assistantTools) as AssistantTool[]).map((name) => (
            <label key={name} className="flex items-center justify-between gap-2">
              <span className="font-mono text-[13px]">{name}</span>
              <Select
                value={requiresApproval(prefs, name) ? 'ask' : 'auto'}
                onChange={(e) =>
                  change({ ...prefs, ask: { ...prefs.ask, [name]: e.target.value === 'ask' } })
                }
              >
                <option value="ask">{t('chat.ask')}</option>
                <option value="auto">{t('chat.auto')}</option>
              </Select>
            </label>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
