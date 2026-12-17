import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/utils';
import TranslationPanel from './TranslationPanel';
import { translationClient } from '@/lib/api/translationClient';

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