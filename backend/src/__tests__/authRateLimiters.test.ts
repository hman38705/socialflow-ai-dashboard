import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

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