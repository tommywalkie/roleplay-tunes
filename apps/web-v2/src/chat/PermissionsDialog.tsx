import type { AssistantTool } from '@dnd/shared';

import { AudioWaveform, LibraryBig, Compass, Map as MapIcon, Plug, Save, Tags, type LucideIcon } from 'lucide-react';

import { useDownloaders } from '../api/downloaders';

import { Dialog } from '../components/Dialog';

import { Disclosure } from '../components/Disclosure';

import { Thumb } from '../components/Illustration';

import { Select } from '../components/ui';

import { useI18n } from '../i18n';

import type { MessageKey } from '../i18n/translations/en';

import { permissionOf, sourceMode, type PermissionMode, type Preferences } from './AssistantSettings';

const MODES: PermissionMode[] = ['auto', 'ask', 'deny'];

/** Each permission's short human-readable label, never its raw key. */
const PERM_LABEL: Record<AssistantTool, MessageKey> = {
  getLibrary: 'chat.perm.getLibrary',
  searchLibrary: 'chat.perm.searchLibrary',
  batchSearchLibrary: 'chat.perm.batchSearchLibrary',
  batchSearchPublic: 'chat.perm.batchSearchPublic',
  getItem: 'chat.perm.getItem',
  getItems: 'chat.perm.getItems',
  searchPublic: 'chat.perm.searchPublic',
  getSources: 'chat.perm.getSources',
  searchSources: 'chat.perm.searchSources',
  previewSource: 'chat.perm.previewSource',
  downloadSource: 'chat.perm.downloadSource',
  addPublic: 'chat.perm.addPublic',
  getPlayer: 'chat.perm.getPlayer',
  listen: 'chat.perm.listen',
  batchListen: 'chat.perm.batchListen',
  setVolume: 'chat.perm.setVolume',
  muteEntry: 'chat.perm.muteEntry',
  removeEntry: 'chat.perm.removeEntry',
  pause: 'chat.perm.pause',
  stop: 'chat.perm.stop',
  savePlayer: 'chat.perm.savePlayer',
  createMix: 'chat.perm.createMix',
  createPlaylist: 'chat.perm.createPlaylist',
  editMetadata: 'chat.perm.editMetadata',
  searchIcons: 'chat.perm.searchIcons',
  editMix: 'chat.perm.editMix',
  deleteMix: 'chat.perm.deleteMix',
  setMixVolumes: 'chat.perm.setMixVolumes',
  listCategories: 'chat.perm.listCategories',
  createCategory: 'chat.perm.createCategory',
  editCategory: 'chat.perm.editCategory',
  deleteCategory: 'chat.perm.deleteCategory',
  listScenes: 'chat.perm.listScenes',
  getScene: 'chat.perm.getScene',
  createScene: 'chat.perm.createScene',
  editScene: 'chat.perm.editScene',
  deleteScene: 'chat.perm.deleteScene',
};

/**
 * The tool permissions, grouped in collapsible categories. searchSources has no own row:
 * it is covered by the per-plugin permissions in the sources category.
 */
const CATEGORIES: { title: MessageKey; icon: LucideIcon; tools: AssistantTool[] }[] = [
  {
    title: 'chat.perms.library',
    icon: LibraryBig,
    tools: [
      'getLibrary',
      'searchLibrary',
      'batchSearchLibrary',
      'batchSearchPublic',
      'getItem',
      'getItems',
      'searchPublic',
      'addPublic',
    ],
  },
  {
    title: 'chat.perms.sources',
    icon: Compass,
    tools: ['getSources', 'previewSource', 'downloadSource'],
  },
  {
    title: 'chat.perms.player',
    icon: AudioWaveform,
    tools: ['getPlayer', 'listen', 'batchListen', 'setVolume', 'muteEntry', 'removeEntry', 'pause', 'stop'],
  },
  {
    title: 'chat.perms.save',
    icon: Save,
    tools: ['savePlayer', 'createMix', 'createPlaylist', 'editMix', 'deleteMix', 'setMixVolumes', 'editMetadata', 'searchIcons'],
  },
  {
    title: 'chat.perms.organize',
    icon: Tags,
    tools: ['listCategories', 'createCategory', 'editCategory', 'deleteCategory'],
  },
  {
    title: 'chat.perms.scenes',
    icon: MapIcon,
    tools: ['listScenes', 'getScene', 'createScene', 'editScene', 'deleteScene'],
  },
];

/**
 * Every permission of the assistant in one place: each tool and each plugin is set to run
 * automatically, ask first, or be refused.
 */
export function PermissionsDialog({
  prefs,
  change,
  close,
}: {
  prefs: Preferences;
  change: (next: Preferences) => void;
  close: () => void;
}) {
  const { t } = useI18n();
  const { data } = useDownloaders();
  const plugins = data?.downloaders ?? [];
  const modeLabel = (mode: PermissionMode) =>
    mode === 'auto' ? t('chat.auto') : mode === 'ask' ? t('chat.ask') : t('chat.deny');
  const modeSelect = (value: PermissionMode, onChange: (mode: PermissionMode) => void) => (
    <Select value={value} onChange={(e) => onChange(e.target.value as PermissionMode)}>
      {MODES.map((mode) => (
        <option key={mode} value={mode}>
          {modeLabel(mode)}
        </option>
      ))}
    </Select>
  );
  return (
    <Dialog title={t('chat.permissions')} onClose={close}>
      <div className="flex flex-col gap-3 text-[14px]">
        <p className="text-[13px] leading-5 text-ink-2">{t('chat.permissions.hint')}</p>
        {CATEGORIES.map((category) => (
          <Disclosure key={category.title} title={t(category.title)} icon={category.icon}>
            <div className="flex flex-col gap-2 px-4 pb-3 max-md:px-0 max-md:pb-2">
              {category.tools.map((name) => (
                <label key={name} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 text-[13px]">{t(PERM_LABEL[name])}</span>
                  <span className="shrink-0">
                    {modeSelect(permissionOf(prefs, name), (mode) =>
                      change({ ...prefs, ask: { ...prefs.ask, [name]: mode } }),
                    )}
                  </span>
                </label>
              ))}
              {category.title === 'chat.perms.sources' && (
                <>
                  <p className="mt-2 text-[13px] leading-5 text-ink-2">{t('chat.sourcePermissions.hint')}</p>
                  {plugins.length === 0 && (
                    <p className="text-[13px] text-ink-3">{t('chat.sourcePermissions.empty')}</p>
                  )}
                  {plugins.map((plugin) => (
                    <label key={plugin.id} className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <Thumb
                          value={
                            plugin.illustration && plugin.illustration.type !== 'none'
                              ? plugin.illustration
                              : plugin.icon
                                ? { type: 'image', url: plugin.icon }
                                : { type: 'none' }
                          }
                          fallback={Plug}
                          size="size-6"
                          radius="rounded-[6px]"
                          iconSize="size-3.5"
                        />
                        <span className="truncate text-[13px]">{plugin.name}</span>
                      </span>
                      <span className="shrink-0">
                        {modeSelect(sourceMode(prefs, plugin.id), (mode) =>
                          change({ ...prefs, sources: { ...prefs.sources, [plugin.id]: mode } }),
                        )}
                      </span>
                    </label>
                  ))}
                </>
              )}
            </div>
          </Disclosure>
        ))}
      </div>
    </Dialog>
  );
}
