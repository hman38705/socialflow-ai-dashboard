import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Breadcrumbs from './Breadcrumbs';
import { render, screen } from '../../test/utils';

describe('Breadcrumbs', () => {
  it('applies the supplied className to the nav element', () => {
    render(
      <MemoryRouter initialEntries={['/settings/profile']}>
        <Breadcrumbs className="custom-crumb-class" />
      </MemoryRouter>,
    );

    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav).toHaveClass('custom-crumb-class');
  });

  it('renders nothing when the route has no breadcrumb chain', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/unknown-route-xyz']}>
        <Breadcrumbs />
      </MemoryRouter>,
    );

    expect(screen.queryByRole('navigation')).toBeNull();
    expect(container.firstChild).toBeNull();
  });
});