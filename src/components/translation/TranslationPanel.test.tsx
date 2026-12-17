import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TranslationPanel from './TranslationPanel';
import * as translationClient from '@/lib/translationClient';

vi.mock('@/lib/translationClient', () => ({
  listLanguages: vi.fn(),
  detectLanguage: vi.fn(),
  estimateCost: vi.fn(),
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