import type { Illustration, Mix, Sound } from '@dnd/shared';
import { Play, Square, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import { AddedBadge } from './AddedBadge';
import { Thumb } from './Illustration';
import { FALLBACK_ICONS, MODE_ICONS, MODE_LABELS } from './kinds';
import { LicenseBadge } from './LicenseBadge';
import { OwnerBadge } from './OwnerBadge';
import { cx, IconButton, Lamp } from './ui';

/**
 * One item as a row: a picture, its name over what it is, and a right-hand group holding the
 * license, who shared it, and the two buttons. The Library lists its items this way, and so do
 * the Sounds and Mixes pages in their list display.
 *
 * Three zones, not a grid of columns. Fixed columns for the owner and the license ate the
 * name's width on a tablet and left the owner stranded in the middle of the row; the group
 * is sized by its own content and sticks to the right edge, so the name keeps everything
 * that is left. On phones the group drops to a band of its own under the text.
 */
export function ItemRow({
  name,
  illustration,
  fallback,
  what,
  owner,
  ownerAvatarUrl,
  description,
  details,
  license,
  addedCount,
  playing,
  onPlay,
  action,
  unavailable = false,
}: {
  name: string;
  illustration: Illustration;
  fallback: LucideIcon;
  /** What the item is, under its name: a sound's mode and length, a mix's sounds. */
  what: ReactNode;
  /** Who shared it, shown with their profile picture or initials. */
  owner: string;
  ownerAvatarUrl: string | null;
  description: string | null;
  /** A sound's own detail lines — who made it, which work — shown above the description. */
  details?: ReactNode;
  license?: string | null;
  /** How many users have it in their library, shown whatever the count. */
  addedCount: number;
  playing: boolean;
  onPlay: () => void;
  /** The item's own action: add, remove, or its menu. */
  action: ReactNode;
  /** A dead link (its file is gone): greyed out, details kept. */
  unavailable?: boolean;
}) {
  const { t } = useI18n();

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-4 py-3 first:border-t-0 md:flex-nowrap md:gap-x-4 md:py-3">
      <Thumb
        value={illustration}
        fallback={fallback}
        lit={playing}
        size="size-12 md:size-14"
        className={cx('shrink-0', unavailable && 'opacity-45 grayscale')}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2">
          <Lamp on={playing} />
          <span
            className={cx('truncate text-[15px] leading-6 font-medium', unavailable && 'text-ink-3')}
          >
            {name}
          </span>
        </span>
        <span className="flex h-5 min-w-0 items-center gap-3 text-[13px] leading-5 text-ink-3">
          {what}
          {license && <LicenseBadge value={license} />}
        </span>
        {details}
        {description && (
          <p className="line-clamp-2 text-[14px] leading-5 text-ink-2 md:line-clamp-1">
            {description}
          </p>
        )}
      </div>
      <div className="flex w-full items-center gap-3 md:w-auto md:shrink-0">
        <OwnerBadge owner={owner} avatarUrl={ownerAvatarUrl} />
        <AddedBadge count={addedCount} />

        <span className="ml-auto flex shrink-0 items-center gap-2 md:ml-0">
          <IconButton
            icon={playing ? Square : Play}
            label={t(playing ? 'library.stop' : 'library.play', { name })}
            aria-pressed={playing}
            onClick={onPlay}
            variant="secondary"
            className={playing ? 'text-lamp hover:text-lamp' : undefined}
          />
          {action}
        </span>
      </div>
    </li>
  );
}

/** A sound's mode and length, under its name in a row. */
export function SoundSummary({ sound }: { sound: Sound }) {
  const { t, duration } = useI18n();
  const ModeIcon = MODE_ICONS[sound.defaultMode];
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <ModeIcon size={14} strokeWidth={1.5} aria-hidden className="shrink-0" />
      <span className="min-w-0 truncate">
        {t(MODE_LABELS[sound.defaultMode])}
        <span className="ml-3 tabular-nums">{duration(sound.durationSec)}</span>
      </span>
    </span>
  );
}

/** How many of a mix's sounds are drawn beside its name. */
const MIX_THUMBS = 4;

/** A mix's sounds, under its name in a row: a small overlapping stack of their pictures. */
export function MixSummary({ mix, byId }: { mix: Mix; byId: Map<string, Sound> }) {
  const { tn } = useI18n();
  const inside = mix.items.slice(0, MIX_THUMBS).map((item) => byId.get(item.soundId));
  const extra = mix.items.length - inside.length;
  return (
    <>
      {inside.length > 0 && (
        <span className="flex shrink-0 items-center" aria-hidden>
          {inside.map((sound, i) => (
            <Thumb
              key={mix.items[i]!.id}
              value={sound?.illustration ?? { type: 'none' }}
              fallback={FALLBACK_ICONS.sound}
              size="size-5"
              radius="rounded-[5px]"
              iconSize="size-3"
              className="-ml-1 ring-1 ring-card first:ml-0"
            />
          ))}
          {/* The count under the name already says how many there are in all. */}
          {extra > 0 && (
            <span className="-ml-1 flex size-5 items-center justify-center rounded-[5px] border border-line bg-raised font-mono text-[10px] leading-none text-ink-3 ring-1 ring-card">
              +{extra}
            </span>
          )}
        </span>
      )}
      <span className="truncate">{tn('count.sounds', mix.items.length)}</span>
    </>
  );
}
