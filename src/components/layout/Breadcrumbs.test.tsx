import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { screen } from '@testing-library/react';
import Breadcrumbs from './Breadcrumbs';
import { render, renderWithProviders } from '../../test/utils';
import { crumbChain } from '../../config/routes';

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
    const { container } = renderWithProviders(<Breadcrumbs />, {
      route: '/unknown-route-xyz',
    });

    expect(screen.queryByRole('navigation')).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it('renders the crumb sequence for a nested route with unique keys', () => {
    const path = '/settings/profile';
    const expectedChain = crumbChain(path);

    renderWithProviders(<Breadcrumbs />, { route: path });

    const nav = screen.getByRole('navigation', { name: /breadcrumb/i });
    const items = screen.getAllByRole('listitem');

    // Assert the crumb sequence matches the expected chain (Settings then Profile)
    expect(items).toHaveLength(expectedChain.length);
    expect(items.map((item) => item.textContent?.trim())).toEqual(
      expectedChain.map((crumb) => crumb.meta.breadcrumb),
    );

    // Assert every rendered crumb has a distinct path so keys are unique
    const paths = expectedChain.map((crumb) => crumb.path);
    expect(new Set(paths).size).toBe(paths.length);

    // Assert the final crumb has aria-current='page' and is not rendered as an anchor
    const lastItem = items[items.length - 1];
    const current = lastItem.querySelector('[aria-current="page"]');
    expect(current).not.toBeNull();
    expect(current?.tagName).not.toBe('A');
    expect(lastItem.querySelector('a')).toBeNull();

    // Assert earlier crumbs are rendered as links to their own paths
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(expectedChain.length - 1);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      expectedChain.slice(0, -1).map((crumb) => crumb.path),
    );

    expect(nav).toBeInTheDocument();
  });

  it('links every non-last crumb to its route path', () => {
    const path = '/settings/profile';
    const expectedChain = crumbChain(path);

    renderWithProviders(<Breadcrumbs />, { initialEntries: [path] });

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(expectedChain.length - 1);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      expectedChain.slice(0, -1).map((crumb) => crumb.path),
    );
  });

  it('marks decorative chevron separators as aria-hidden', () => {
    renderWithProviders(<Breadcrumbs />, { initialEntries: ['/settings/profile'] });

    const items = screen.getAllByRole('listitem');
    const chevrons = items
      .map((item) => item.querySelector('svg'))
      .filter((svg): svg is SVGElement => svg !== null);

    expect(chevrons).toHaveLength(items.length - 1);
    chevrons.forEach((chevron) => {
      expect(chevron).toHaveAttribute('aria-hidden', 'true');
    });
  });

  it('exposes the breadcrumb accessibility attributes for a multi-level route', () => {
    renderWithProviders(<Breadcrumbs />, { initialEntries: ['/settings/profile'] });

    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav).toHaveAttribute('aria-label', 'Breadcrumb');

    const items = screen.getAllByRole('listitem');
    expect(items.length).toBeGreaterThan(1);

    // Every separator chevron is decorative and hidden from assistive tech
    const separators = nav.querySelectorAll('svg');
    expect(separators.length).toBe(items.length - 1);
    separators.forEach((separator) => {
      expect(separator).toHaveAttribute('aria-hidden', 'true');
    });

    // Only the final crumb is marked as the current page
    const current = nav.querySelectorAll('[aria-current]');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute('aria-current', 'page');
    expect(current[0].textContent?.trim()).toBe('Profile');
  });

  it('renders a single non-link crumb with no separator for a top-level route', () => {
    const { container } = renderWithProviders(<Breadcrumbs />, { initialEntries: ['/analytics'] });

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(1);

    const crumb = items[0].querySelector('[aria-current="page"]');
    expect(crumb).not.toBeNull();
    expect(crumb?.tagName).toBe('SPAN');
    expect(crumb?.textContent?.trim()).toBe('Analytics');
    expect(items[0].querySelector('a')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('renders the full crumb chain with link targets for a nested route', () => {
    const path = '/settings/profile';

    renderWithProviders(<Breadcrumbs />, { initialEntries: [path] });

    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.textContent?.trim())).toEqual(['Settings', 'Profile']);

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent('Settings');
    expect(links[0]).toHaveAttribute('href', '/settings');
  });

  it('renders the last crumb as a non-link with aria-current', () => {
    const path = '/settings/profile';
    const expectedChain = crumbChain(path);
    const lastCrumb = expectedChain[expectedChain.length - 1];

    renderWithProviders(<Breadcrumbs />, { initialEntries: [path] });

    const items = screen.getAllByRole('listitem');
    const lastItem = items[items.length - 1];
    const current = lastItem.querySelector('[aria-current="page"]');

    expect(current).not.toBeNull();
    expect(current?.tagName).not.toBe('A');
    expect(current?.textContent?.trim()).toBe(lastCrumb.meta.breadcrumb);
    expect(lastItem.querySelector('a')).toBeNull();
  });

  it('renders the final crumb as a non-link span with aria-current="page"', () => {
    renderWithProviders(<Breadcrumbs />, { initialEntries: ['/settings/profile'] });

    const items = screen.getAllByRole('listitem');
    const lastItem = items[items.length - 1];
    const current = lastItem.querySelector('[aria-current="page"]');

    expect(current).not.toBeNull();
    expect(current?.tagName).toBe('SPAN');
    expect(current).toHaveTextContent('Profile');
    expect(lastItem.querySelector('a')).toBeNull();
  });

  it('renders null for an unknown path', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/definitely-not-a-route']}>
        <Breadcrumbs />
      </MemoryRouter>,
    );

    expect(container.firstChild).toBeNull();
  });

  it('renders null for an unmatched pathname', () => {
    const { container } = renderWithProviders(<Breadcrumbs />, {
      initialEntries: ['/not-a-registered-route'],
    });

    expect(screen.queryByRole('navigation')).toBeNull();
    expect(container.firstChild).toBeNull();
  });
});