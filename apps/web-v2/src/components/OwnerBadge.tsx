import { Popover } from './Popover';
import { useI18n } from '../i18n';
import { Avatar } from './Avatar';
import { cx } from './ui';

/**
 * Who shared an item: their profile picture (or initials), and their name beside them when
 * there is room.
 *
 * The name shows on phones and tablets, where the row has a band of its own for it, and
 * again from 1440px up. Between those — a desktop window that is not wide — only the
 * initials show, and the name is in a `Popover` on the badge, so it is never lost.
 */
export function OwnerBadge({ owner, avatarUrl }: { owner: string; avatarUrl?: string | null }) {
  const { t } = useI18n();

  return (
    <Popover label={t('library.by', { name: owner })} note={owner} className="min-w-0">
      <span className="flex min-w-0 items-center gap-2">
        <Avatar name={owner} url={avatarUrl} className="size-6 text-[10px] leading-none" />
        <span
          aria-hidden
          className={cx('max-w-[10rem] truncate text-[13px] leading-5', 'lg:max-wide:hidden')}
        >
          {owner}
        </span>
      </span>
    </Popover>
  );
}
