import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/utils';
import { Breadcrumbs } from './Breadcrumbs';
import { crumbChain } from '../../config/routes';

describe('Breadcrumbs', () => {
  it('renders the crumb sequence for a nested route with unique keys', () => {
    const path = '/settings/profile';
    const expectedChain = crumbChain(path);

    renderWithProviders(<Breadcrumbs />, { initialEntries: [path] });

    const nav = screen.getByRole('navigation', { name: /breadcrumb/i });
    const items = screen.getAllByRole('listitem');

    // Assert the crumb sequence matches the expected chain (Settings then Profile)
    expect(items).toHaveLength(expectedChain.length);
    expect(items.map((item) => item.textContent?.trim())).toEqual(
      expectedChain.map((crumb) => crumb.label),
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

    expect(nav).toBeInTheDocument();
  });
});