import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TranslationPanel, { isRtlLanguage, filterLanguages } from './TranslationPanel';
import * as translationClient from '@/lib/translationClient';
import type { SupportedLanguage } from '@/types/translation';

const listLanguagesMock = vi.fn();
const detectLanguageMock = vi.fn();
const estimateCostMock = vi.fn();

vi.mock('../../services/translationClient', () => ({
  translationClient: {
    listLanguages: (...args: unknown[]) => listLanguagesMock(...args),
    detectLanguage: (...args: unknown[]) => detectLanguageMock(...args),
    estimateCost: (...args: unknown[]) => estimateCostMock(...args),
  },
}));

vi.mock('@/lib/translationClient', () => ({
  listLanguages: vi.fn(),
  detectLanguage: vi.fn(),
  estimateCost: vi.fn(),
}));

vi.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    translate: vi.fn(),
    isLoading: false,
    error: null,
    result: null,
    reset: vi.fn(),
  }),
}));

const mockLanguages = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
];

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
    vi.mocked(translationClient.listLanguages).mockResolvedValue(mockLanguages as never);
    vi.mocked(translationClient.detectLanguage).mockResolvedValue('en' as never);
    vi.mocked(translationClient.estimateCost).mockResolvedValue(0 as never);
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