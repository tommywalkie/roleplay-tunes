import {
  assistantPreferencesSchema,
  type AssistantPreferences,
  type AssistantTool,
  type Me,
  type PermissionMode,
} from '@dnd/shared';

import { useQueryClient } from '@tanstack/react-query';

import { useEffect, useMemo } from 'react';

import { api } from '../api/client';

import { keys, useMe } from '../api/hooks';

import { Dialog } from '../components/Dialog';

import { Check, X } from 'lucide-react';

import { Segmented } from '../components/ui';

import { useI18n } from '../i18n';

import { writes } from './tools';

export type Preferences = AssistantPreferences;
export type { PermissionMode };

/** Stored preferences predate the tri-state modes: booleans meant ask (true) or auto (false). */
function migrateMode(value: unknown): PermissionMode | undefined {
  if (value === true) return 'ask';
  if (value === false) return 'auto';
  if (value === 'auto' || value === 'ask' || value === 'deny') return value;
  return undefined;
}

export const permissionOf = (prefs: Preferences, name: AssistantTool) =>
  prefs.ask[name] ?? (writes.has(name) ? 'ask' : 'auto');

export const requiresApproval = (prefs: Preferences, name: AssistantTool) =>
  permissionOf(prefs, name) === 'ask';

export const sourceMode = (prefs: Preferences, sourceId: string): PermissionMode =>
  prefs.sources[sourceId] ?? 'ask';

const DEFAULT_PREFS: Preferences = { tools: true, thoughts: true, ask: {}, sources: {} };

/** Reads stored preferences, migrating the old boolean modes (true meant ask, false auto). */
function sanitize(value: unknown): Preferences {
  const parsed = assistantPreferencesSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const ask: Preferences['ask'] = {};
  const sources: Preferences['sources'] = {};
  if (value && typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if (v.ask && typeof v.ask === 'object')
      for (const [name, mode] of Object.entries(v.ask as Record<string, unknown>)) {
        const migrated = migrateMode(mode);
        if (migrated) ask[name] = migrated;
      }
    if (v.sources && typeof v.sources === 'object')
      for (const [sourceId, mode] of Object.entries(v.sources as Record<string, unknown>)) {
        const migrated = migrateMode(mode);
        if (migrated) sources[sourceId] = migrated;
      }
  }
  return {
    thoughts: !value || typeof value !== 'object' || (value as { thoughts?: unknown }).thoughts !== false,
    tools: !value || typeof value !== 'object' || (value as { tools?: unknown }).tools !== false,
    ask,
    sources,
  };
}

/**
 * The assistant's permissions for the signed-in user, persisted on their account
 * (`PATCH /api/me/ai`), so they follow them across devices. Preferences stored in
 * localStorage by older versions are migrated up once, then dropped.
 */
export function usePreferences() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  // Stable reference: consumers pass prefs to memoized components.
  const prefs = useMemo(
    () => (me?.aiPreferences ? sanitize(me.aiPreferences) : DEFAULT_PREFS),
    [me?.aiPreferences],
  );

  useEffect(() => {
    if (!me || me.aiPreferences !== null) return;
    const key = `assistant.preferences.${me.id}`;
    const raw = localStorage.getItem(key);
    if (!raw) return;
    try {
      localStorage.removeItem(key);
      const migrated = sanitize(JSON.parse(raw));
      if (migrated === DEFAULT_PREFS) return;
      void api<Me>('/api/me/ai', {
        method: 'PATCH',
        json: { enabled: me.aiEnabled, preferences: migrated },
      }).then((updated) => qc.setQueryData(keys.me, updated));
    } catch {
      /* Nothing to migrate. */
    }
  }, [me?.id, me?.aiPreferences]);

  return {
    prefs,
    change: (next: Preferences) => {
      if (!me) return;
      void api<Me>('/api/me/ai', {
        method: 'PATCH',
        json: { enabled: me.aiEnabled, preferences: next },
      }).then((updated) => qc.setQueryData(keys.me, updated));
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
      </div>
    </Dialog>
  );
}
