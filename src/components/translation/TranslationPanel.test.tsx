import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/utils';
import TranslationPanel, { isRtlLanguage, filterLanguages } from './TranslationPanel';
import { translationClient } from '@/lib/api/translationClient';
import type { SupportedLanguage } from '@/types/translation';

vi.mock('@/lib/api/translationClient', () => ({
  translationClient: {
    listLanguages: vi.fn(),
    detectLanguage: vi.fn(),
  },
}));

const mockedListLanguages = vi.mocked(translationClient.listLanguages);
const mockedDetectLanguage = vi.mocked(translationClient.detectLanguage);

const englishLanguage = {
  code: 'en',
  name: 'English',
  nativeName: 'English',
  direction: 'ltr',
};

const spanishLanguage = {
  code: 'es',
  name: 'Spanish',
  nativeName: 'Español',
  direction: 'ltr',
};

describe('TranslationPanel auto-detect label', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedListLanguages.mockResolvedValue([englishLanguage, spanishLanguage]);
    mockedDetectLanguage.mockResolvedValue(null);
  });

  it('shows plain Auto-detect when no detected language name is provided', async () => {
    renderWithProviders(
      <TranslationPanel defaultSourceLanguage="auto" />
    );

    await waitFor(() => {
      expect(mockedListLanguages).toHaveBeenCalled();
    });

    const button = await screen.findByRole('combobox', { name: /source language/i });
    expect(button).toHaveTextContent('Auto-detect');
    expect(button).not.toHaveTextContent('Auto-detect (');
  });

  it('shows Auto-detect (English) when a detected language name is provided', async () => {
    mockedDetectLanguage.mockResolvedValue('en');

    renderWithProviders(
      <TranslationPanel defaultSourceLanguage="auto" />
    );

    const button = await screen.findByRole('combobox', { name: /source language/i });
    await waitFor(() => {
      expect(button).toHaveTextContent('Auto-detect (English)');
    });
  });

  it('updates the label when the detected language name changes', async () => {
    mockedDetectLanguage.mockResolvedValue('en');

    const { rerender } = renderWithProviders(
      <TranslationPanel defaultSourceLanguage="auto" />
    );

    const button = await screen.findByRole('combobox', { name: /source language/i });
    await waitFor(() => {
      expect(button).toHaveTextContent('Auto-detect (English)');
    });

    mockedDetectLanguage.mockResolvedValue('es');

    rerender(<TranslationPanel defaultSourceLanguage="auto" />);

    await waitFor(() => {
      expect(button).toHaveTextContent('Auto-detect (Spanish)');
    });
  });
});

const languages: SupportedLanguage[] = [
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
    expect(filterLanguages(languages, '')).toEqual(languages);
  });

  it('returns the full list for a whitespace-only query', () => {
    expect(filterLanguages(languages, '   ')).toEqual(languages);
  });

  it('matches by name case-insensitively', () => {
    expect(filterLanguages(languages, 'arabic')).toEqual([languages[1]]);
    expect(filterLanguages(languages, 'ARABIC')).toEqual([languages[1]]);
  });

  it('matches by nativeName case-insensitively', () => {
    expect(filterLanguages(languages, 'español')).toEqual([languages[3]]);
    expect(filterLanguages(languages, 'ESPAÑOL')).toEqual([languages[3]]);
  });

  it('matches by code case-insensitively', () => {
    expect(filterLanguages(languages, 'he')).toEqual([languages[2]]);
    expect(filterLanguages(languages, 'HE')).toEqual([languages[2]]);
  });

  it('trims whitespace around the query', () => {
    expect(filterLanguages(languages, '  french  ')).toEqual([languages[4]]);
  });

  it('returns an empty array for a non-matching query', () => {
    expect(filterLanguages(languages, 'zzzz')).toEqual([]);
  });
});