import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/utils';
import TwoFactorSetup from './TwoFactorSetup';

const SECRET = 'JBSWY3DPEHPK3PXP';

describe('TwoFactorSetup secret reveal toggle', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          secret: SECRET,
          qrCodeDataUrl: 'data:image/png;base64,abc',
          recoveryCodes: ['code-1', 'code-2'],
        }),
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('hides the manual secret by default', async () => {
    renderWithProviders(
      <TwoFactorSetup onComplete={vi.fn()} onCancel={vi.fn()} />
    );

    const manualSecret = await screen.findByTestId('manual-secret');
    expect(manualSecret).toBeInTheDocument();
    expect(manualSecret.textContent).not.toContain(SECRET);
  });

  it('reveals and re-hides the manual secret when toggling', async () => {
    const user = userEvent.setup();

    renderWithProviders(
      <TwoFactorSetup onComplete={vi.fn()} onCancel={vi.fn()} />
    );

    const manualSecret = await screen.findByTestId('manual-secret');
    expect(manualSecret.textContent).not.toContain(SECRET);

    const toggle = screen.getByTestId('reveal-toggle');
    await user.click(toggle);

    await waitFor(() => {
      expect(screen.getByTestId('manual-secret').textContent).toContain(SECRET);
    });

    await user.click(toggle);

    await waitFor(() => {
      expect(screen.getByTestId('manual-secret').textContent).not.toContain(
        SECRET
      );
    });
  });
});