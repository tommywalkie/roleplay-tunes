import type { Mix, Scene, Sound } from '@dnd/shared';
import { Ellipsis, Pencil, Play, Unlink } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { defaultPlay, usePlayer } from '../audio/player';
import { ItemRow, MixSummary, SoundSummary } from '../components/ItemRow';
import type { Layout } from '../components/ListView';
import { Menu } from '../components/Menu';
import { SoundDetails } from '../components/SoundDetails';
import { IconButton } from '../components/ui';
import {
  FALLBACK_ICONS,
  KIND_ICONS,
  KIND_LABELS,
  MODE_HINTS,
  MODE_ICONS,
  MODE_LABELS,
} from '../components/kinds';
import { LicenseBadge } from '../components/LicenseBadge';
import type { MenuItem } from '../components/Menu';
import { Popover } from '../components/Popover';
import { Tile } from '../components/Tile';
import { useToast } from '../components/Toasts';
import { PausesDialog } from './PausesDialog';
import { useI18n } from '../i18n';

/** The three dots at the end of a row: the item's menu, or its editor. */
function RowMenuButton({
  name,
  label,
  menu,
  onEdit,
}: {
  name: string;
  label: string;
  menu?: MenuItem[];
  onEdit?: () => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  return (
    <>
      <IconButton
        icon={Ellipsis}
        label={label}
        variant="secondary"
        aria-haspopup={menu ? 'menu' : undefined}
        aria-expanded={menu ? anchor !== null : undefined}
        onClick={(e) => (menu ? setAnchor(e.currentTarget) : onEdit?.())}
      />
      {menu && anchor && <Menu title={name} items={menu} anchor={anchor} onClose={close} />}
    </>
  );
}

/** The broken-link mark of a sound whose file is gone, with a note saying so. */
function UnavailableMark() {
  const { t } = useI18n();
  return (
    <Popover label={t('sound.unavailable')} note={t('sound.unavailableHint')}>
      <Unlink size={12} strokeWidth={1.75} aria-hidden className="shrink-0 text-danger" />
    </Popover>
  );
}

/**
 * What a tile of somebody else's item offers instead of its editor (in Discover): `actions`
 * join its corner menu, `rowAction` stands at the end of its row in the list display.
 */
interface CatalogProps {
  actions?: MenuItem[];
  rowAction?: ReactNode;
}

/**
 * A sound on the board: tap to play (or to stop a loop that plays). Its corner menu plays
 * it another way than its own mode, or opens the editor. Shown as a tile, a compact tile
 * (picture and name), or a row.
 */
export function SoundTile({
  sound,
  onEdit,
  layout = 'classic',
  actions = [],
  rowAction,
}: {
  sound: Sound;
  /** Absent for a sound that is not the reader's to edit. */
  onEdit?: () => void;
  layout?: Layout;
} & CatalogProps) {
  const { t, duration } = useI18n();
  const player = usePlayer();
  const toast = useToast();
  const [askPauses, setAskPauses] = useState(false);
  const ModeIcon = MODE_ICONS[sound.defaultMode];
  // The newest run drives the bar when the same one-shot is fired several times.
  const shot = player.snapshot.activeOneshots.findLast((o) => o.soundId === sound.id);
  // A dead link: it keeps its details and its menu (edit, remove), but cannot play.
  const gone = () => toast(t('sound.unavailableToast', { name: sound.name }), 'error');
  const play = (run: () => void) => (sound.unavailable ? gone : run);

  const menu: MenuItem[] = [
    {
      label: t('play.default'),
      hint: t('play.defaultHint', { mode: t(MODE_LABELS[sound.defaultMode]) }),
      icon: Play,
      onSelect: play(() => player.playSoundAs(sound, defaultPlay(sound))),
    },
    {
      label: t('play.once'),
      icon: MODE_ICONS.oneshot,
      onSelect: play(() => player.playSoundAs(sound, { mode: 'oneshot' })),
    },
    {
      label: t('play.loop'),
      icon: MODE_ICONS.loop,
      onSelect: play(() => player.playSoundAs(sound, { mode: 'loop' })),
    },
    {
      label: t('play.randomPauses'),
      icon: MODE_ICONS.recurring,
      onSelect: play(() => setAskPauses(true)),
    },
    ...(onEdit ? [{ label: t('common.edit'), icon: Pencil, onSelect: onEdit }] : []),
    ...actions,
  ];
  const pauses = askPauses && <PausesDialog sound={sound} onClose={() => setAskPauses(false)} />;

  if (layout === 'list') {
    return (
      <>
        {pauses}
        <ItemRow
          name={sound.name}
          illustration={sound.illustration}
          fallback={FALLBACK_ICONS.sound}
          what={
            <>
              {sound.unavailable && <UnavailableMark />}
              <SoundSummary sound={sound} />
            </>
          }
          owner={sound.ownerName}
          ownerAvatarUrl={sound.ownerAvatarUrl}
          description={sound.description}
          details={<SoundDetails sound={sound} />}
          license={sound.license}
          addedCount={sound.addedCount}
          playing={player.isSoundPlaying(sound.id)}
          onPlay={play(() => player.toggleSound(sound))}
          unavailable={sound.unavailable}
          action={
            rowAction ?? (
              <RowMenuButton
                name={sound.name}
                label={t('play.menu', { name: sound.name })}
                menu={menu}
                onEdit={onEdit}
              />
            )
          }
        />
      </>
    );
  }

  return (
    <>
      {/* A portal: it renders in the body, so the grid keeps only list items. */}
      {pauses}
      <Tile
        menu={menu}
        compact={layout === 'compact'}
        tiny={layout === 'tiny'}
        name={sound.name}
        illustration={sound.illustration}
        fallback={FALLBACK_ICONS.sound}
        active={player.isSoundPlaying(sound.id)}
        progress={shot}
        onPress={play(() => player.toggleSound(sound))}
        unavailable={sound.unavailable}
        editLabel={t('play.menu', { name: sound.name })}
        addedCount={sound.addedCount}
        meta={
          <>
            {sound.unavailable && <UnavailableMark />}
            <Popover
              label={t(MODE_LABELS[sound.defaultMode])}
              note={
                <>
                  <span className="block font-medium text-ink">
                    {t(MODE_LABELS[sound.defaultMode])}
                  </span>
                  {t(MODE_HINTS[sound.defaultMode])}
                </>
              }
            >
              <ModeIcon size={12} strokeWidth={1.5} aria-hidden />
            </Popover>
            <span className="min-w-0 truncate">{duration(sound.durationSec)}</span>
            {sound.license && <LicenseBadge value={sound.license} size="size-3.5" />}
          </>
        }
      />
    </>
  );
}

/**
 * A mix on the board: tap to start it in place of what plays, tap again to stop it. A
 * playlist plays on top of what plays instead, one sound after another.
 */
export function MixTile({
  mix,
  onEdit,
  layout = 'classic',
  soundsById,
  actions = [],
  rowAction,
}: {
  mix: Mix;
  /** Absent for a mix that is not the reader's to edit. */
  onEdit?: () => void;
  layout?: Layout;
  /** The reader's sounds, for the pictures a row shows of the sounds inside. */
  soundsById?: Map<string, Sound>;
} & CatalogProps) {
  const { t, tn } = useI18n();
  const player = usePlayer();
  const MixIcon = KIND_ICONS[mix.kind];
  const SoundIcon = FALLBACK_ICONS.sound;
  // Its editor alone needs no menu; anything else it offers does.
  const menu: MenuItem[] | undefined =
    actions.length > 0
      ? [...(onEdit ? [{ label: t('common.edit'), icon: Pencil, onSelect: onEdit }] : []), ...actions]
      : undefined;
  if (layout === 'list') {
    return (
      <ItemRow
        name={mix.name}
        illustration={mix.illustration}
        fallback={KIND_ICONS[mix.kind]}
        what={<MixSummary mix={mix} byId={soundsById ?? new Map()} />}
        owner={mix.ownerName}
        ownerAvatarUrl={mix.ownerAvatarUrl}
        description={mix.description}
        addedCount={mix.addedCount}
        playing={player.isMixPlaying(mix.id)}
        onPlay={() => player.toggleMix(mix)}
        action={
          rowAction ??
          ((onEdit || menu) && (
            <RowMenuButton
              name={mix.name}
              label={t('common.editItem', { name: mix.name })}
              menu={menu}
              onEdit={onEdit}
            />
          ))
        }
      />
    );
  }
  return (
    <Tile
      compact={layout === 'compact'}
      tiny={layout === 'tiny'}
      name={mix.name}
      illustration={mix.illustration}
      fallback={KIND_ICONS[mix.kind]}
      active={player.isMixPlaying(mix.id)}
      onPress={() => player.toggleMix(mix)}
      onEdit={onEdit}
      menu={menu}
      editLabel={t('common.editItem', { name: mix.name })}
      addedCount={mix.addedCount}
      // A mix says so, and says how many sounds it holds: the number carries its own note,
      // since the word would crowd a line that also counts who added the mix.
      meta={
        <span className="flex min-w-0 items-center gap-1.5">
          <MixIcon size={12} strokeWidth={1.5} aria-hidden className="shrink-0" />
          {t(KIND_LABELS[mix.kind])}
          <Popover label={tn('count.sounds', mix.items.length)} note={tn('count.sounds', mix.items.length)}>
            <span className="flex min-w-0 items-center gap-1.5">
              <SoundIcon size={12} strokeWidth={1.5} aria-hidden className="shrink-0" />
              <span className="tabular-nums">{mix.items.length}</span>
            </span>
          </Popover>
        </span>
      }
    />
  );
}

/** A scene opens its own page. It is lit while one of its mixes plays. */
export function SceneTile({ scene, onEdit }: { scene: Scene; onEdit: () => void }) {
  const { t, tn } = useI18n();
  const player = usePlayer();
  const playing = player.snapshot.mix;
  const SceneIcon = FALLBACK_ICONS.scene;
  const MixIcon = FALLBACK_ICONS.mix;
  const SoundIcon = FALLBACK_ICONS.sound;
  // The counts, spelled out: the tile has room for the icons alone, the note for the words.
  const contents = `${tn('count.mixes', scene.mixIds.length)}, ${tn('count.sounds', scene.soundIds.length)}`;
  return (
    <Tile
      name={scene.name}
      illustration={scene.illustration}
      fallback={FALLBACK_ICONS.scene}
      active={playing !== null && scene.mixIds.includes(playing.id)}
      to={`/scenes/${scene.id}`}
      onEdit={onEdit}
      editLabel={t('common.editItem', { name: scene.name })}
      // A scene says so, then counts what it holds: the note hangs on the counts alone.
      meta={
        <span className="flex min-w-0 items-center gap-1.5">
          <SceneIcon size={12} strokeWidth={1.5} aria-hidden className="shrink-0" />
          {t('kind.scene')}
          <Popover
            label={contents}
            note={
              <span className="flex flex-col gap-1 tabular-nums">
                <span className="flex items-center gap-1.5">
                  <MixIcon size={12} strokeWidth={1.5} aria-hidden className="shrink-0" />
                  {tn('count.mixes', scene.mixIds.length)}
                </span>
                <span className="flex items-center gap-1.5">
                  <SoundIcon size={12} strokeWidth={1.5} aria-hidden className="shrink-0" />
                  {tn('count.sounds', scene.soundIds.length)}
                </span>
              </span>
            }
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <MixIcon size={12} strokeWidth={1.5} aria-hidden className="shrink-0" />
              {scene.mixIds.length}
              <SoundIcon size={12} strokeWidth={1.5} aria-hidden className="shrink-0" />
              {scene.soundIds.length}
            </span>
          </Popover>
        </span>
      }
    />
  );
}
