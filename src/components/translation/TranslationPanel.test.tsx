import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils';
import TranslationPanel from './TranslationPanel';

const mockListLanguages = vi.fn();

vi.mock('@/lib/translationClient', () => ({
  translationClient: {
    listLanguages: (...args: unknown[]) => mockListLanguages(...args),
  },
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => ({
    translate: vi.fn(),
    result: null,
    error: null,
    reset: vi.fn(),
    loading: false,
  }),
}));

const languages = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
];

describe('TranslationPanel language search', () => {
  beforeEach(() => {
    mockListLanguages.mockReset();
    mockListLanguages.mockResolvedValue(languages);
  });

  async function openSourceLanguageSearch() {
    const user = userEvent.setup();
    render(<TranslationPanel />);

    await waitFor(() => {
      expect(mockListLanguages).toHaveBeenCalled();
    });

    const sourceButton = screen.getByRole('button', {
      name: /source language/i,
    });
    await user.click(sourceButton);

    const searchInput = await screen.findByPlaceholderText('Search language...');
    return { user, searchInput };
  }

  it('filters languages when the query has leading and trailing spaces', async () => {
    const { user, searchInput } = await openSourceLanguageSearch();

    await user.type(searchInput, ' span ');

    expect(screen.getByRole('option', { name: 'Spanish' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'English' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'French' })).not.toBeInTheDocument();
  });

  it('matches lowercase language names with an uppercase query', async () => {
    const { user, searchInput } = await openSourceLanguageSearch();

    await user.type(searchInput, 'SPANISH');

    expect(screen.getByRole('option', { name: 'Spanish' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'English' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'French' })).not.toBeInTheDocument();
  });

  it('shows the full language list for an empty query', async () => {
    await openSourceLanguageSearch();

    expect(screen.getByRole('option', { name: 'English' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Spanish' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'French' })).toBeInTheDocument();
  });

  it('shows the full language list for a whitespace-only query', async () => {
    const { user, searchInput } = await openSourceLanguageSearch();

    await user.type(searchInput, ' ');

    expect(screen.getByRole('option', { name: 'English' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Spanish' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'French' })).toBeInTheDocument();
  });
});