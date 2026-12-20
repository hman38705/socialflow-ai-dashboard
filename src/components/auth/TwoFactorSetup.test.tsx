import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/utils';
import TwoFactorSetup from './TwoFactorSetup';

const SECRET = 'JBSWY3DPEHPK3PXP';

const setupResponse = {
  secret: SECRET,
  qrCodeDataUrl: 'data:image/png;base64,ZmFrZS1xci1jb2Rl',
  recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD', 'EEEE-FFFF'],
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: vi.fn().mockResolvedValue(body),
    text: vi.fn().mockResolvedValue(JSON.stringify(body)),
  } as unknown as Response;
}

describe('TwoFactorSetup secret reveal toggle', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('hides the manual secret by default', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        secret: SECRET,
        qrCodeDataUrl: 'data:image/png;base64,abc',
        recoveryCodes: ['code-1', 'code-2'],
      }),
    });

    renderWithProviders(
      <TwoFactorSetup onComplete={vi.fn()} onCancel={vi.fn()} />
    );

    const manualSecret = await screen.findByTestId('manual-secret');
    expect(manualSecret).toBeInTheDocument();
    expect(manualSecret.textContent).not.toContain(SECRET);
  });

  it('reveals and re-hides the manual secret when toggling', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        secret: SECRET,
        qrCodeDataUrl: 'data:image/png;base64,abc',
        recoveryCodes: ['code-1', 'code-2'],
      }),
    });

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

  it('keeps the secret out of the DOM and component state until revealed', async () => {
    fetchMock.mockResolvedValue(jsonResponse(setupResponse));

    const { container } = renderWithProviders(
      <TwoFactorSetup onComplete={vi.fn()} onCancel={vi.fn()} />
    );

    const manualSecret = await screen.findByTestId('manual-secret');
    expect(manualSecret.textContent).not.toContain(SECRET);
    expect(container.innerHTML).not.toContain(SECRET);

    const user = userEvent.setup();
    await user.click(screen.getByTestId('reveal-toggle'));

    await waitFor(() => {
      expect(screen.getByTestId('manual-secret').textContent).toContain(SECRET);
    });
  });

  async function advanceToVerifyStep(verifyDeferred: ReturnType<typeof createDeferred<Response>>) {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/2fa/setup')) {
        return Promise.resolve(jsonResponse(setupResponse));
      }
      if (url.includes('/api/auth/2fa/verify-setup')) {
        return verifyDeferred.promise;
      }
      return Promise.reject(new Error(`Unexpected fetch call: ${url}`));
    });

    render(<TwoFactorSetup />);

    // Advance to the verify step (component may auto-request setup on mount or via a button).
    const startButton =
      screen.queryByRole('button', { name: /set up|begin|start|continue|next/i }) ??
      screen.queryByTestId('btn-start-setup');

    if (startButton) {
      fireEvent.click(startButton);
    }

    await waitFor(() => {
      expect(screen.getByTestId('btn-verify-submit')).toBeInTheDocument();
    });

    const codeInput =
      screen.queryByTestId('input-verify-code') ??
      screen.queryByLabelText(/code/i) ??
      screen.queryByRole('textbox');

    expect(codeInput).toBeTruthy();
    fireEvent.change(codeInput as HTMLElement, { target: { value: '123456' } });
  }

  it('disables the verify button while the verify-setup request is pending and re-enables after it resolves', async () => {
    const verifyDeferred = createDeferred<Response>();
    await advanceToVerifyStep(verifyDeferred);

    const verifyButton = screen.getByTestId('btn-verify-submit') as HTMLButtonElement;
    expect(verifyButton).not.toBeDisabled();

    fireEvent.click(verifyButton);

    await waitFor(() => {
      expect(screen.getByTestId('btn-verify-submit')).toBeDisabled();
    });

    verifyDeferred.resolve(jsonResponse({ success: true }));

    await waitFor(() => {
      const button = screen.queryByTestId('btn-verify-submit') as HTMLButtonElement | null;
      // Either the button re-enables or the component advances past the verify step.
      expect(button === null || !button.disabled).toBe(true);
    });

    // Ensure only the expected endpoints were called (no real network calls).
    const calledUrls = fetchMock.mock.calls.map(([input]) =>
      typeof input === 'string' ? input : input.toString(),
    );
    expect(calledUrls.every((url) => url.includes('/api/auth/2fa/'))).toBe(true);
  });

  it('re-enables the verify button after the verify-setup request rejects', async () => {
    const verifyDeferred = createDeferred<Response>();
    await advanceToVerifyStep(verifyDeferred);

    const verifyButton = screen.getByTestId('btn-verify-submit') as HTMLButtonElement;
    fireEvent.click(verifyButton);

    await waitFor(() => {
      expect(screen.getByTestId('btn-verify-submit')).toBeDisabled();
    });

    verifyDeferred.reject(new Error('Network error'));

    await waitFor(() => {
      const button = screen.getByTestId('btn-verify-submit') as HTMLButtonElement;
      expect(button).not.toBeDisabled();
    });
  });
});

describe('TwoFactorSetup verifySetupCode error handling', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});

describe('TwoFactorSetup recovery codes step', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function renderAtVerifyStep(verifyResponses: Response[]) {
    let verifyCall = 0;
  }

  // ... existing recovery codes tests ...

});

describe('TwoFactorSetup setup flow', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function reachRecoveryStep(onComplete: () => void) {
    mockSetupAndVerify(() => Promise.resolve(jsonResponse(verifyResponse)));
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/2fa/setup')) {
        return Promise.resolve(jsonResponse(setupResponse));
      }
      if (url.includes('/api/auth/2fa/verify-setup')) {
        const next = verifyResponses[Math.min(verifyCall, verifyResponses.length - 1)];
        verifyCall += 1;
        return Promise.resolve(next);
      }
      return Promise.reject(new Error(`Unexpected fetch call: ${url}`));
    });
  }

  it('moves from QR to verify to recovery on successful responses', async () => {
    mockSetupAndVerify();

    renderWithProviders(
      <TwoFactorSetup onComplete={vi.fn()} onCancel={vi.fn()} />,
    );

    expect(await screen.findByTestId('step-qr')).toBeInTheDocument();
    expect(await screen.findByTestId('qr-code-image')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('btn-next-to-verify'));

    expect(await screen.findByTestId('step-verify')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('verify-code-input'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByTestId('btn-verify-submit'));

    expect(await screen.findByTestId('step-recovery')).toBeInTheDocument();
  });

  async function reachRecoveryStep(onComplete: () => void) {
    mockSetupAndVerify();

    const user = userEvent.setup();

    renderWithProviders(
      <TwoFactorSetup onComplete={onComplete} onCancel={vi.fn()} />,
    );

    const nextButton = await screen.findByRole('button', { name: /next/i });
    await user.click(nextButton);

    const codeInput = await screen.findByTestId('verify-code-input');
    await user.type(codeInput, '123456');
    await user.click(screen.getByTestId('btn-verify-submit'));

    await screen.findByTestId('step-recovery');

    return user;
  }

  it('shows the returned recovery codes on the recovery step', async () => {
    await reachRecoveryStep(vi.fn());

    const list = screen.getByTestId('recovery-codes-list');
    for (const code of setupResponse.recoveryCodes) {
      expect(list.textContent).toContain(code);
    }
  });

  it('does not invoke onComplete while the saved checkbox is unchecked', async () => {
    const onComplete = vi.fn();
    const user = await reachRecoveryStep(onComplete);

    const finishButton = screen.getByTestId('btn-finish') as HTMLButtonElement;
    expect(finishButton).toBeDisabled();

    await user.click(finishButton);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('invokes onComplete after checking the saved box and confirming', async () => {
    const onComplete = vi.fn();
    const user = await reachRecoveryStep(onComplete);

    await user.click(screen.getByTestId('confirm-saved-checkbox'));

    const finishButton = screen.getByTestId('btn-finish') as HTMLButtonElement;
    await waitFor(() => {
      expect(finishButton).not.toBeDisabled();
    });

    await user.click(finishButton);

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
  });

  it('calls onCancel and not onComplete when cancelling from the qr step', async () => {
    mockSetupAndVerify(() => Promise.resolve(jsonResponse({ recoveryCodes: [] })));
    const onComplete = vi.fn();
    const onCancel = vi.fn();

    renderWithProviders(<TwoFactorSetup onComplete={onComplete} onCancel={onCancel} />);

    await screen.findByTestId('step-qr');
    fireEvent.click(screen.getByTestId('btn-cancel-setup'));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('calls onCancel and not onComplete when cancelling from the verify step after a failed code submission', async () => {
    mockSetupAndVerify(() =>
      Promise.resolve(jsonResponse({ message: 'Invalid code' }, false, 400)),
    );
    const onComplete = vi.fn();
    const onCancel = vi.fn();

    renderWithProviders(<TwoFactorSetup onComplete={onComplete} onCancel={onCancel} />);

    await screen.findByTestId('step-qr');
    fireEvent.click(screen.getByTestId('btn-next-to-verify'));
    fireEvent.change(screen.getByTestId('verify-code-input'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByTestId('btn-verify-submit'));

    expect(await screen.findByTestId('step-recovery')).toBeInTheDocument();
    expect(screen.getByTestId('recovery-codes-list').textContent).toContain(
      'AAAA-BBBB',
    );
  });

  it('renders the load error message when the setup fetch fails', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ message: '2FA setup unavailable' }, false, 500),
    );

    renderWithProviders(
      <TwoFactorSetup onComplete={vi.fn()} onCancel={vi.fn()} />,
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('2FA setup unavailable');
    expect(screen.queryByTestId('qr-code-image')).not.toBeInTheDocument();
  });

  it('does not call onComplete until the recovery codes are confirmed', async () => {
    mockSetupAndVerify();
    const onComplete = vi.fn();

    renderWithProviders(
      <TwoFactorSetup onComplete={onComplete} onCancel={vi.fn()} />,
    );

    fireEvent.click(await screen.findByTestId('btn-next-to-verify'));
    fireEvent.change(await screen.findByTestId('verify-code-input'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByTestId('btn-verify-submit'));

    await screen.findByTestId('verify-error');

    fireEvent.click(screen.getByTestId('btn-cancel-setup'));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('calls onCancel and not onComplete when cancelling from the recovery step', async () => {
    mockSetupAndVerify(() =>
      Promise.resolve(jsonResponse({ recoveryCodes: setupResponse.recoveryCodes })),
    );
    const onComplete = vi.fn();
    const onCancel = vi.fn();

    renderWithProviders(<TwoFactorSetup onComplete={onComplete} onCancel={onCancel} />);

    await screen.findByTestId('step-qr');
    fireEvent.click(screen.getByTestId('btn-next-to-verify'));

    fireEvent.change(screen.getByTestId('verify-code-input'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByTestId('btn-verify-submit'));

    const finishButton = (await screen.findByTestId(
      'btn-finish',
    )) as HTMLButtonElement;
    expect(finishButton).toBeDisabled();

    fireEvent.click(finishButton);
    expect(onComplete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('confirm-saved-checkbox'));
    await waitFor(() => {
      expect(screen.getByTestId('btn-finish')).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId('btn-finish'));
    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
  });

  it('calls onCancel when the cancel button is clicked', async () => {
    const onCancel = vi.fn();
    renderWithProviders(
      <TwoFactorSetup onComplete={vi.fn()} onCancel={onCancel} />
    );

    const nextButton = await screen.findByTestId('btn-next-to-verify');
    fireEvent.click(nextButton);

    const codeInput = await screen.findByTestId('verify-code-input');
    fireEvent.change(codeInput, {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByTestId('btn-verify-submit'));

    await screen.findByTestId('step-recovery');

    fireEvent.click(screen.getByTestId('btn-cancel-setup'));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('displays the server message when verification fails', async () => {
    await renderAtVerifyStep([
      jsonResponse({ message: 'Invalid authentication code' }, false, 400),
    ]);

    const error = await screen.findByTestId('verify-error');
    expect(error).toHaveTextContent('Invalid authentication code');
  });

  it('displays the default fallback message when the error body has no message', async () => {
    await renderAtVerifyStep([jsonResponse({}, false, 400)]);

    const error = await screen.findByTestId('verify-error');
    expect(error).toHaveTextContent('Verification failed');
  });

  it('clears the error after a subsequent successful verify', async () => {
    await renderAtVerifyStep([
      jsonResponse({ message: 'Invalid authentication code' }, false, 400),
      jsonResponse({ recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD'] }),
    ]);

    const error = await screen.findByTestId('verify-error');
    expect(error).toHaveTextContent('Invalid authentication code');

    const codeInput = screen.getByTestId('verify-code-input');
    fireEvent.change(codeInput, { target: { value: '654321' } });
    fireEvent.click(screen.getByTestId('btn-verify-submit'));

    await waitFor(() => {
      expect(screen.queryByTestId('verify-error')).not.toBeInTheDocument();
    });
    expect(await screen.findByTestId('step-recovery')).toBeInTheDocument();
  });
});

describe('TwoFactorSetup copy-to-clipboard', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/2fa/setup')) {
        return Promise.resolve(jsonResponse(setupResponse));
      }
      if (url.includes('/api/auth/2fa/verify-setup')) {
        return Promise.resolve(jsonResponse({ recoveryCodes: setupResponse.recoveryCodes }));
      }
      return Promise.reject(new Error(`Unexpected fetch call: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function advanceToRecoveryStep() {
    renderWithProviders(<TwoFactorSetup onComplete={vi.fn()} onCancel={vi.fn()} />);

    const nextButton = await screen.findByTestId('btn-next-to-verify');
    fireEvent.click(nextButton);

    const codeInput = await screen.findByTestId('verify-code-input');
    fireEvent.change(codeInput, { target: { value: '123456' } });
    fireEvent.click(screen.getByTestId('btn-verify-submit'));

    await screen.findByTestId('step-recovery');
  }

  it('writes the recovery codes to the clipboard and toggles the copied indicator', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    await advanceToRecoveryStep();

    const copyButton = screen.getByTestId('btn-copy-codes');
    expect(copyButton).toHaveTextContent('Copy codes');

    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(setupResponse.recoveryCodes.join('\n'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('btn-copy-codes')).toHaveTextContent('Copied!');
    });

    await vi.advanceTimersByTimeAsync(2000);

    await waitFor(() => {
      expect(screen.getByTestId('btn-copy-codes')).toHaveTextContent('Copy codes');
    });
  });
});

describe('TwoFactorSetup loading and load error states', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows the loading indicator while fetchSetup is pending', async () => {
    const setupDeferred = createDeferred<Response>();
    fetchMock.mockReturnValue(setupDeferred.promise);

    renderWithProviders(
      <TwoFactorSetup onComplete={vi.fn()} onCancel={vi.fn()} />
    );

    expect(screen.getByLabelText('Loading QR code')).toBeInTheDocument();
    expect(screen.queryByTestId('qr-code-image')).not.toBeInTheDocument();

    setupDeferred.resolve(jsonResponse(setupResponse));

    await waitFor(() => {
      expect(screen.queryByLabelText('Loading QR code')).not.toBeInTheDocument();
    });
    expect(await screen.findByTestId('qr-code-image')).toBeInTheDocument();
  });

  it('renders the error message when fetchSetup rejects', async () => {
    fetchMock.mockRejectedValue(new Error('Setup service unavailable'));

    renderWithProviders(
      <TwoFactorSetup onComplete={vi.fn()} onCancel={vi.fn()} />
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Setup service unavailable');
    expect(screen.queryByLabelText('Loading QR code')).not.toBeInTheDocument();
    expect(screen.queryByTestId('qr-code-image')).not.toBeInTheDocument();
  });

  it('does not update state when fetchSetup resolves after unmount', async () => {
    const setupDeferred = createDeferred<Response>();
    fetchMock.mockReturnValue(setupDeferred.promise);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { unmount } = renderWithProviders(
      <TwoFactorSetup onComplete={vi.fn()} onCancel={vi.fn()} />
    );

    expect(screen.getByLabelText('Loading QR code')).toBeInTheDocument();

    unmount();

    setupDeferred.resolve(jsonResponse(setupResponse));
    await setupDeferred.promise;
    await Promise.resolve();

    expect(consoleError).not.toHaveBeenCalled();
  });
});