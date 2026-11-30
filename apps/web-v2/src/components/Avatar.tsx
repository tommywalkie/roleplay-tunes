import { cx } from './ui';

/** Up to two letters for the avatar: the first letters of the first two words of the name. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.slice(0, 2).map((w) => [...w][0] ?? '');
  return letters.join('').toLocaleUpperCase() || '?';
}

/**
 * Someone's round picture: the profile picture they uploaded, or their initials. Decorative:
 * the name is always said beside it or in its label, so it is hidden from screen readers.
 * `className` sets the size and the letters' type size.
 */
export function Avatar({
  name,
  url,
  className,
}: {
  name: string;
  url: string | null | undefined;
  className: string;
}) {
  return (
    <span
      aria-hidden
      className={cx(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-line-strong bg-raised font-medium text-ink-2',
        className,
      )}
    >
      {url ? (
        <img src={url} alt="" className="size-full object-cover" draggable={false} />
      ) : (
        initials(name)
      )}
    </span>
  );
}
