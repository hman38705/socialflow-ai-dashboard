import type { Request, Response } from 'express';

type LimiterMiddleware = (req: Request, res: Response, next: () => void) => void;

const ENV_KEYS = [
  'AUTH_LOGIN_RATE_LIMIT_WINDOW_MS',
  'AUTH_LOGIN_RATE_LIMIT_MAX',
  'AUTH_REFRESH_RATE_LIMIT_WINDOW_MS',
  'AUTH_REFRESH_RATE_LIMIT_MAX',
] as const;

const originalEnv: Record<string, string | undefined> = {};

for (const key of ENV_KEYS) {
  originalEnv[key] = process.env[key];
}

function clearRateLimitEnv(): void {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
}

function restoreRateLimitEnv(): void {
  for (const key of ENV_KEYS) {
    const value = originalEnv[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

async function loadLimiters(): Promise<{
  loginRegisterLimiter: LimiterMiddleware;
  refreshLimiter: LimiterMiddleware;
}> {
  jest.resetModules();
  const mod = await import('../shared/middleware/authRateLimiters');
  return {
    loginRegisterLimiter: mod.loginRegisterLimiter as unknown as LimiterMiddleware,
    refreshLimiter: mod.refreshLimiter as unknown as LimiterMiddleware,
  };
}

function createMockReq(): Request {
  return {
    ip: '127.0.0.1',
    headers: {},
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as Request;
}

function createMockRes(): {
  res: Response;
  status: jest.Mock;
  json: jest.Mock;
  getHeader: jest.Mock;
  setHeader: jest.Mock;
} {
  const status = jest.fn();
  const json = jest.fn();
  const getHeader = jest.fn().mockReturnValue('60');
  const setHeader = jest.fn();

  const res = {
    status,
    json,
    getHeader,
    setHeader,
    send: jest.fn(),
    end: jest.fn(),
  } as unknown as Response;

  status.mockReturnValue(res);

  return { res, status, json, getHeader, setHeader };
}

/**
 * Invoke the limiter repeatedly with fresh mock req/res until it responds
 * with a 429 (i.e. the limiter's max has been exceeded). Returns the number
 * of allowed requests before the limiter kicked in, plus the final res mock.
 */
function invokeUntilLimited(
  limiter: LimiterMiddleware,
  maxAttempts = 200
): {
  allowedCount: number;
  status: jest.Mock;
  json: jest.Mock;
  getHeader: jest.Mock;
} {
  let allowedCount = 0;

  for (let i = 0; i < maxAttempts; i += 1) {
    const req = createMockReq();
    const { res, status, json, getHeader } = createMockRes();
    const next = jest.fn();

    limiter(req, res, next);

    if (status.mock.calls.some((call) => call[0] === 429)) {
      return { allowedCount, status, json, getHeader };
    }

    if (next.mock.calls.length > 0) {
      allowedCount += 1;
    }
  }

  throw new Error(
    `Limiter did not trigger a 429 response within ${maxAttempts} attempts`
  );
}

describe('authRateLimiters', () => {
  beforeEach(() => {
    clearRateLimitEnv();
  });

  afterEach(() => {
    restoreRateLimitEnv();
    jest.resetModules();
  });

  describe('loginRegisterLimiter', () => {
    it('defaults to a max of 10 requests', async () => {
      const { loginRegisterLimiter } = await loadLimiters();

      const { allowedCount, status } = invokeUntilLimited(loginRegisterLimiter);

      expect(allowedCount).toBe(10);
      expect(status).toHaveBeenCalledWith(429);
    });

    it('applies env overrides for max and window', async () => {
      process.env.AUTH_LOGIN_RATE_LIMIT_MAX = '3';
      process.env.AUTH_LOGIN_RATE_LIMIT_WINDOW_MS = '12345';

      const { loginRegisterLimiter } = await loadLimiters();

      const { allowedCount, status } = invokeUntilLimited(loginRegisterLimiter);

      expect(allowedCount).toBe(3);
      expect(status).toHaveBeenCalledWith(429);
    });

    it('returns a 429 payload with RATE_LIMIT_EXCEEDED and numeric retryAfter', async () => {
      process.env.AUTH_LOGIN_RATE_LIMIT_MAX = '1';

      const { loginRegisterLimiter } = await loadLimiters();

      const { json } = invokeUntilLimited(loginRegisterLimiter);

      expect(json).toHaveBeenCalledTimes(1);
      const payload = json.mock.calls[0][0] as Record<string, unknown>;

      expect(payload).toEqual(
        expect.objectContaining({
          success: false,
          code: 'RATE_LIMIT_EXCEEDED',
        })
      );
      expect(typeof payload.retryAfter).toBe('number');
    });
  });

  describe('refreshLimiter', () => {
    it('defaults to a max of 30 requests', async () => {
      const { refreshLimiter } = await loadLimiters();

      const { allowedCount, status } = invokeUntilLimited(refreshLimiter);

      expect(allowedCount).toBe(30);
      expect(status).toHaveBeenCalledWith(429);
    });

    it('applies env overrides for max and window', async () => {
      process.env.AUTH_REFRESH_RATE_LIMIT_MAX = '4';
      process.env.AUTH_REFRESH_RATE_LIMIT_WINDOW_MS = '54321';

      const { refreshLimiter } = await loadLimiters();

      const { allowedCount, status } = invokeUntilLimited(refreshLimiter);

      expect(allowedCount).toBe(4);
      expect(status).toHaveBeenCalledWith(429);
    });

    it('returns a 429 payload with RATE_LIMIT_EXCEEDED and numeric retryAfter', async () => {
      process.env.AUTH_REFRESH_RATE_LIMIT_MAX = '1';

      const { refreshLimiter } = await loadLimiters();

      const { json } = invokeUntilLimited(refreshLimiter);

      expect(json).toHaveBeenCalledTimes(1);
      const payload = json.mock.calls[0][0] as Record<string, unknown>;

      expect(payload).toEqual(
        expect.objectContaining({
          success: false,
          code: 'RATE_LIMIT_EXCEEDED',
        })
      );
      expect(typeof payload.retryAfter).toBe('number');
    });
  });
});