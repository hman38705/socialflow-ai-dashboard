import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

type AnyFn = (...args: any[]) => any;

const makeReq = (overrides: Record<string, any> = {}): any => ({
  user: undefined,
  ip: undefined,
  headers: {},
  ...overrides,
});

const makeRes = (): any => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  res.send = jest.fn(() => res);
  res.setHeader = jest.fn(() => res);
  res.end = jest.fn(() => res);
  return res;
};

describe('authRateLimiters TRANSLATION_BATCH_MAX_TEXTS', () => {
  const originalValue = process.env.TRANSLATION_BATCH_MAX_TEXTS;

  beforeEach(() => {
    jest.resetModules();
  });

  afterEach(() => {
    if (originalValue === undefined) {
      delete process.env.TRANSLATION_BATCH_MAX_TEXTS;
    } else {
      process.env.TRANSLATION_BATCH_MAX_TEXTS = originalValue;
    }
    jest.resetModules();
  });

  it('defaults to 20 when the env var is unset', async () => {
    delete process.env.TRANSLATION_BATCH_MAX_TEXTS;

    const { TRANSLATION_BATCH_MAX_TEXTS } = await import(
      '../shared/middleware/authRateLimiters'
    );

    expect(TRANSLATION_BATCH_MAX_TEXTS).toBe(20);
  });

  it('uses a valid positive env override', async () => {
    process.env.TRANSLATION_BATCH_MAX_TEXTS = '50';

    const { TRANSLATION_BATCH_MAX_TEXTS } = await import(
      '../shared/middleware/authRateLimiters'
    );

    expect(TRANSLATION_BATCH_MAX_TEXTS).toBe(50);
  });

  it('falls back to 20 for an invalid non-numeric value', async () => {
    process.env.TRANSLATION_BATCH_MAX_TEXTS = 'abc';

    const { TRANSLATION_BATCH_MAX_TEXTS } = await import(
      '../shared/middleware/authRateLimiters'
    );

    expect(TRANSLATION_BATCH_MAX_TEXTS).toBe(20);
  });

  it('falls back to 20 for a zero value', async () => {
    process.env.TRANSLATION_BATCH_MAX_TEXTS = '0';

    const { TRANSLATION_BATCH_MAX_TEXTS } = await import(
      '../shared/middleware/authRateLimiters'
    );

    expect(TRANSLATION_BATCH_MAX_TEXTS).toBe(20);
  });

  it('falls back to 20 for a negative value', async () => {
    process.env.TRANSLATION_BATCH_MAX_TEXTS = '-5';

    const { TRANSLATION_BATCH_MAX_TEXTS } = await import(
      '../shared/middleware/authRateLimiters'
    );

    expect(TRANSLATION_BATCH_MAX_TEXTS).toBe(20);
  });
});

describe('authRateLimiters', () => {
  describe('translationLimiter lazy resolution (#2248)', () => {
    let mutableAiLimiter: AnyFn | undefined;

    beforeEach(() => {
      jest.resetModules();
      mutableAiLimiter = undefined;
    });

    afterEach(() => {
      jest.resetModules();
      jest.dontMock('../../middleware/rateLimit');
    });

    const loadAuthRateLimiters = () => {
      jest.doMock('../../middleware/rateLimit', () => {
        const actual = jest.requireActual('../../middleware/rateLimit') as any;
        return {
          ...actual,
          get aiLimiter() {
            return mutableAiLimiter;
          },
        };
      });
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      return require('../../shared/middleware/authRateLimiters');
    };

    it('calls next() when aiLimiter is unset', () => {
      const { translationLimiter } = loadAuthRateLimiters();
      const req = makeReq();
      const res = makeRes();
      const next = jest.fn();

      translationLimiter(req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
    });

    it('delegates to aiLimiter when it is set, passing req, res and next through', () => {
      const aiLimiter = jest.fn();
      mutableAiLimiter = aiLimiter;

      const { translationLimiter } = loadAuthRateLimiters();
      const req = makeReq();
      const res = makeRes();
      const next = jest.fn();

      translationLimiter(req, res, next);

      expect(aiLimiter).toHaveBeenCalledTimes(1);
      expect(aiLimiter).toHaveBeenCalledWith(req, res, next);
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('facebookPostLimiter key generator (#2249)', () => {
    beforeEach(() => {
      jest.resetModules();
      jest.dontMock('../../middleware/rateLimit');
    });

    const loadFacebookPostLimiter = () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const mod = require('../../shared/middleware/authRateLimiters');
      return mod.facebookPostLimiter;
    };

    const getKeyGenerator = (limiter: any): AnyFn => {
      if (typeof limiter?.keyGenerator === 'function') {
        return limiter.keyGenerator;
      }
      if (typeof limiter?.options?.keyGenerator === 'function') {
        return limiter.options.keyGenerator;
      }
      throw new Error('Unable to locate keyGenerator on facebookPostLimiter');
    };

    it('uses req.user.id when an authenticated user is present', () => {
      const limiter = loadFacebookPostLimiter();
      const keyGenerator = getKeyGenerator(limiter);

      const req = makeReq({ user: { id: 'user-123' }, ip: '10.0.0.1' });
      const res = makeRes();

      expect(keyGenerator(req, res)).toBe('user-123');
    });

    it('falls back to req.ip when no user is attached', () => {
      const limiter = loadFacebookPostLimiter();
      const keyGenerator = getKeyGenerator(limiter);

      const req = makeReq({ user: undefined, ip: '10.0.0.1' });
      const res = makeRes();

      expect(keyGenerator(req, res)).toBe('10.0.0.1');
    });

    it("falls back to 'unknown' when neither user nor ip is available", () => {
      const limiter = loadFacebookPostLimiter();
      const keyGenerator = getKeyGenerator(limiter);

      const req = makeReq({ user: undefined, ip: undefined });
      const res = makeRes();

      expect(keyGenerator(req, res)).toBe('unknown');
    });
  });
});