import { render, screen } from '@testing-library/react';
import { AudioLines } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import { ItemRow } from './ItemRow';
import { OwnerBadge } from './OwnerBadge';

const badge = () => screen.getByRole('button', { name: 'By Grace Hopper' });

describe('OwnerBadge', () => {
  it("shows the owner's picture when they have one", () => {
    render(
      <I18nProvider initial="en">
        <OwnerBadge owner="Grace Hopper" avatarUrl="/api/images/k1" />
      </I18nProvider>,
    );
    expect(badge().querySelector('img')).toHaveAttribute('src', '/api/images/k1');
    expect(badge()).not.toHaveTextContent('GH');
  });

  it('shows the initials without one', () => {
    render(
      <I18nProvider initial="en">
        <OwnerBadge owner="Grace Hopper" avatarUrl={null} />
      </I18nProvider>,
    );
    expect(badge().querySelector('img')).toBeNull();
    expect(badge()).toHaveTextContent('GH');
  });
});

describe('ItemRow', () => {
  const renderRow = (ownerAvatarUrl: string | null) =>
    render(
      <I18nProvider initial="en">
        <ul>
          <ItemRow
            name="Harbor bells"
            illustration={{ type: 'none' }}
            fallback={AudioLines}
            what="Loop"
            owner="Grace Hopper"
            ownerAvatarUrl={ownerAvatarUrl}
            description={null}
            addedCount={0}
            playing={false}
            onPlay={vi.fn()}
            action={null}
          />
        </ul>
      </I18nProvider>,
    );

  it("hands the owner's picture to the owner badge", () => {
    renderRow('/api/images/k1');
    expect(badge().querySelector('img')).toHaveAttribute('src', '/api/images/k1');
  });

  it('falls back to the initials for an owner without a picture', () => {
    renderRow(null);
    expect(badge().querySelector('img')).toBeNull();
    expect(badge()).toHaveTextContent('GH');
  });
});
