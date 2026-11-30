import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar, initials } from './Avatar';

describe('Avatar', () => {
  it('shows the picture when there is one, and no initials', () => {
    const { container } = render(
      <Avatar name="Grace Hopper" url="/api/images/k1" className="size-6" />,
    );
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('src', '/api/images/k1');
    expect(img).toHaveAttribute('alt', '');
    expect(container).not.toHaveTextContent('GH');
  });

  it('shows the initials without a picture', () => {
    for (const url of [null, undefined]) {
      const { container, unmount } = render(
        <Avatar name="Grace Hopper" url={url} className="size-6" />,
      );
      expect(container.querySelector('img')).toBeNull();
      expect(container).toHaveTextContent('GH');
      unmount();
    }
  });

  it('is hidden from screen readers: the name is always said beside it', () => {
    const { container } = render(<Avatar name="Grace Hopper" url={null} className="size-6" />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden');
  });
});

describe('initials', () => {
  it('takes the first letters of the first two words, or a question mark', () => {
    expect(initials('grace brewster hopper')).toBe('GB');
    expect(initials('  Ada  ')).toBe('A');
    expect(initials('   ')).toBe('?');
  });
});
