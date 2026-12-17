import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils';
import TranslationPanel, { isRtlLanguage, filterLanguages } from './TranslationPanel';
import type { SupportedLanguage } from '@/types/translation';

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

const supportedLanguages: SupportedLanguage[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'he', name: 'Hebrew', nativeName: 'עברית' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
];

describe('isRtlLanguage', () => {
  it('returns true for RTL base codes', () => {
    expect(isRtlLanguage('ar')).toBe(true);
    expect(isRtlLanguage('he')).toBe(true);
    expect(isRtlLanguage('fa')).toBe(true);
  });

  it('returns true for region-suffixed RTL codes', () => {
    expect(isRtlLanguage('ar-EG')).toBe(true);
    expect(isRtlLanguage('he-IL')).toBe(true);
    expect(isRtlLanguage('fa-IR')).toBe(true);
  });

  it('returns false for non-RTL codes', () => {
    expect(isRtlLanguage('en')).toBe(false);
    expect(isRtlLanguage('es')).toBe(false);
    expect(isRtlLanguage('fr-FR')).toBe(false);
  });

  it('returns false for "auto" and empty strings', () => {
    expect(isRtlLanguage('auto')).toBe(false);
    expect(isRtlLanguage('')).toBe(false);
  });
});

describe('filterLanguages', () => {
  it('returns the full list for an empty query', () => {
    expect(filterLanguages(supportedLanguages, '')).toEqual(supportedLanguages);
  });

  it('returns the full list for a whitespace-only query', () => {
    expect(filterLanguages(supportedLanguages, '   ')).toEqual(supportedLanguages);
  });

  it('matches by name case-insensitively', () => {
    expect(filterLanguages(supportedLanguages, 'arabic')).toEqual([supportedLanguages[1]]);
    expect(filterLanguages(supportedLanguages, 'ARABIC')).toEqual([supportedLanguages[1]]);
  });

  it('matches by nativeName case-insensitively', () => {
    expect(filterLanguages(supportedLanguages, 'español')).toEqual([supportedLanguages[3]]);
    expect(filterLanguages(supportedLanguages, 'ESPAÑOL')).toEqual([supportedLanguages[3]]);
  });

  it('matches by code case-insensitively', () => {
    expect(filterLanguages(supportedLanguages, 'he')).toEqual([supportedLanguages[2]]);
    expect(filterLanguages(supportedLanguages, 'HE')).toEqual([supportedLanguages[2]]);
  });

  it('trims whitespace around the query', () => {
    expect(filterLanguages(supportedLanguages, '  french  ')).toEqual([supportedLanguages[4]]);
  });

  it('returns an empty array for a non-matching query', () => {
    expect(filterLanguages(supportedLanguages, 'zzzz')).toEqual([]);
  });
});