import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TranslationPanel from './TranslationPanel';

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

vi.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    translate: vi.fn(),
    isLoading: false,
    error: null,
    result: null,
    reset: vi.fn(),
  }),
}));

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