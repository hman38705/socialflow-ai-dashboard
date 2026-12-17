import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const configureApiMock = vi.fn();
const createRootMock = vi.fn();
const renderMock = vi.fn();

vi.mock('../api/configure', () => ({
  configureApi: (...args: unknown[]) => configureApiMock(...args),
}));

vi.mock('react-dom/client', () => ({
  createRoot: (...args: unknown[]) => createRootMock(...args),
}));

vi.mock('../App', () => ({
  default: () => null,
}));

describe('main entry point', () => {
  beforeEach(() => {
    vi.resetModules();
    configureApiMock.mockReset();
    createRootMock.mockReset();
    renderMock.mockReset();
    createRootMock.mockReturnValue({ render: renderMock });
    vi.stubEnv('VITE_API_URL', 'https://api.example.test');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('configures the API with the refresh interceptor disabled and the env base URL', async () => {
    const fakeRoot = document.createElement('div');
    vi.spyOn(document, 'getElementById').mockReturnValue(fakeRoot);

    await import('../main');

    expect(configureApiMock).toHaveBeenCalledTimes(1);
    const options = configureApiMock.mock.calls[0][0] as {
      baseUrl?: string;
      enableRefreshInterceptor?: boolean;
    };
    expect(options.enableRefreshInterceptor).toBe(false);
    expect(options.baseUrl).toBe('https://api.example.test');
  });

  it('throws when the root element is missing', async () => {
    vi.spyOn(document, 'getElementById').mockReturnValue(null);

    await expect(import('../main')).rejects.toThrow(
      'Root element #root not found',
    );
  });

  it('creates a root and renders when the root element is present', async () => {
    const fakeRoot = document.createElement('div');
    vi.spyOn(document, 'getElementById').mockReturnValue(fakeRoot);

    await import('../main');

    expect(createRootMock).toHaveBeenCalledTimes(1);
    expect(createRootMock).toHaveBeenCalledWith(fakeRoot);
    expect(renderMock).toHaveBeenCalledTimes(1);
  });
});