import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderWithProviders, render } from '@/test/utils';
import TranslationPanel, { isRtlLanguage, filterLanguages } from './TranslationPanel';
import { translationClient } from '@/lib/api/translationClient';
import * as translationClientModule from '@/lib/translationClient';
import type { SupportedLanguage } from '@/types/translation';

vi.mock('@/lib/api/translationClient', () => ({
  translationClient: {
    listLanguages: vi.fn(),
    detectLanguage: vi.fn(),
  },
}));

const mockListLanguages = vi.fn();

vi.mock('@/lib/translationClient', () => ({
  translationClient: {
    listLanguages: (...args: unknown[]) => mockListLanguages(...args),
  },
  listLanguages: vi.fn(),
  detectLanguage: vi.fn(),
  estimateCost: vi.fn(),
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

const languages = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
];

const mockLanguages = [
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

function renderPanel() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TranslationPanel />
    </QueryClientProvider>,
  );
}

describe('TranslationPanel LanguageCombobox click-outside close', () => {
  beforeEach(() => {
    listLanguagesMock.mockResolvedValue([
      { code: 'en', name: 'English' },
      { code: 'es', name: 'Spanish' },
    ]);
    detectLanguageMock.mockResolvedValue({ code: 'en', name: 'English' });
    estimateCostMock.mockResolvedValue({ cost: 0 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    listLanguagesMock.mockReset();
    detectLanguageMock.mockReset();
    estimateCostMock.mockReset();
  });

  const getSourceComboboxButton = () => {
    const buttons = screen.getAllByRole('button', { hidden: true });
    const combobox = buttons.find(
      (button) => button.getAttribute('aria-haspopup') === 'listbox',
    );
    if (!combobox) {
      throw new Error('Source language combobox button not found');
    }
    return combobox;
  };

  it('closes the dropdown on an outside mousedown', async () => {
    render(<TranslationPanel />);

    const button = getSourceComboboxButton();
    fireEvent.click(button);

    await waitFor(() => {
      expect(button).toHaveAttribute('aria-expanded', 'true');
    });

    fireEvent.mouseDown(document.body);

    await waitFor(() => {
      expect(button).toHaveAttribute('aria-expanded', 'false');
    });
  });

  it('keeps the dropdown open on an inside mousedown', async () => {
    render(<TranslationPanel />);

    const button = getSourceComboboxButton();
    fireEvent.click(button);

    await waitFor(() => {
      expect(button).toHaveAttribute('aria-expanded', 'true');
    });

    const searchInput = screen.getByRole('textbox');
    fireEvent.mouseDown(searchInput);

    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('removes the document mousedown listener on unmount', async () => {
    const addEventListenerSpy = vi.spyOn(document, 'addEventListener');
    const removeEventListenerSpy = vi.spyOn(document, 'removeEventListener');

    const { unmount } = render(<TranslationPanel />);

    const addedMousedownCalls = addEventListenerSpy.mock.calls.filter(
      ([eventName]) => eventName === 'mousedown',
    );
    expect(addedMousedownCalls.length).toBeGreaterThan(0);

    const addedHandlers = addedMousedownCalls.map(([, handler]) => handler);

    unmount();

    const removedMousedownCalls = removeEventListenerSpy.mock.calls.filter(
      ([eventName]) => eventName === 'mousedown',
    );
    expect(removedMousedownCalls.length).toBeGreaterThan(0);

    const removedHandlers = removedMousedownCalls.map(([, handler]) => handler);

    addedHandlers.forEach((handler) => {
      expect(removedHandlers).toContain(handler);
    });
  });
});

describe('TranslationPanel disabled combobox state', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(translationClientModule.listLanguages).mockResolvedValue(mockLanguages as never);
    vi.mocked(translationClientModule.detectLanguage).mockResolvedValue('en' as never);
    vi.mocked(translationClientModule.estimateCost).mockResolvedValue(0 as never);
  });

  it('renders the source language toggle button as disabled and does not open the list on click', async () => {
    renderPanel();

    const toggleButton = await screen.findByRole('button', {
      name: /Source Language|Auto-detect/i,
    });

    expect(toggleButton).toBeDisabled();
    expect(toggleButton).toHaveAttribute('aria-haspopup', 'listbox');

    fireEvent.click(toggleButton);

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/Search language/i)).not.toBeInTheDocument();
  });

  it('applies disabled styling or aria-disabled state to the toggle button', async () => {
    renderPanel();

    const toggleButton = await screen.findByRole('button', {
      name: /Source Language|Auto-detect/i,
    });

    const hasDisabledClass = toggleButton.className.includes('disabled:opacity-50');
    const hasAriaDisabled = toggleButton.getAttribute('aria-disabled') === 'true';

    expect(hasDisabledClass || hasAriaDisabled).toBe(true);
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