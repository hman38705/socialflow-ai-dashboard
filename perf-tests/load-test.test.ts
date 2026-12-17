import { describe, it, expect, vi } from 'vitest';

vi.mock('k6/http', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    del: vi.fn(),
    patch: vi.fn(),
    batch: vi.fn(),
    request: vi.fn(),
  },
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
  patch: vi.fn(),
  batch: vi.fn(),
  request: vi.fn(),
}));

vi.mock('k6', () => ({
  default: {
    check: vi.fn(),
    group: vi.fn(),
    sleep: vi.fn(),
    fail: vi.fn(),
  },
  check: vi.fn(),
  group: vi.fn(),
  sleep: vi.fn(),
  fail: vi.fn(),
}));

interface Scenario {
  executor?: string;
  exec?: string;
  startTime?: string;
  duration?: string;
  stages?: Array<{ duration: string; target: number }>;
  tags?: Record<string, string>;
  [key: string]: unknown;
}

interface Options {
  scenarios?: Record<string, Scenario>;
  [key: string]: unknown;
}

/**
 * Parse a k6 duration string (e.g. '30s', '1m', '5m40s', '1h2m3s', '500ms')
 * into milliseconds.
 */
function parseDuration(duration: string): number {
  const trimmed = duration.trim();
  if (trimmed === '') {
    throw new Error('Empty duration string');
  }

  const unitMs: Record<string, number> = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
  };

  const pattern = /(\d+(?:\.\d+)?)(ms|s|m|h)/g;
  let total = 0;
  let matched = false;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(trimmed)) !== null) {
    matched = true;
    const value = parseFloat(match[1]);
    const unit = match[2];
    total += value * unitMs[unit];
  }

  if (!matched || pattern.lastIndex !== trimmed.length) {
    throw new Error(`Invalid duration string: ${duration}`);
  }

  return total;
}

function scenarioStartMs(scenario: Scenario): number {
  return scenario.startTime ? parseDuration(scenario.startTime) : 0;
}

function scenarioEndMs(scenario: Scenario): number {
  const start = scenarioStartMs(scenario);

  if (Array.isArray(scenario.stages) && scenario.stages.length > 0) {
    const stagesTotal = scenario.stages.reduce(
      (sum, stage) => sum + parseDuration(stage.duration),
      0,
    );
    return start + stagesTotal;
  }

  if (scenario.duration) {
    return start + parseDuration(scenario.duration);
  }

  return start;
}

async function loadOptions(): Promise<Options> {
  const mod = await import('./load-test.js');
  const options = (mod as { options?: Options; default?: { options?: Options } }).options
    ?? (mod as { default?: { options?: Options } }).default?.options;

  if (!options) {
    throw new Error('load-test.js does not export an options object');
  }

  return options;
}

describe('perf-tests/load-test.js options', () => {
  it('schedules ai_concurrency at or after the smoke and load scenarios end', async () => {
    const options = await loadOptions();
    const scenarios = options.scenarios ?? {};

    const smoke = scenarios.smoke;
    const load = scenarios.load;
    const aiConcurrency = scenarios.ai_concurrency;

    expect(smoke, 'smoke scenario should be defined').toBeDefined();
    expect(load, 'load scenario should be defined').toBeDefined();
    expect(aiConcurrency, 'ai_concurrency scenario should be defined').toBeDefined();

    const smokeEnd = scenarioEndMs(smoke);
    const loadEnd = scenarioEndMs(load);
    const aiStart = scenarioStartMs(aiConcurrency);

    expect(aiStart).toBeGreaterThanOrEqual(smokeEnd);
    expect(aiStart).toBeGreaterThanOrEqual(loadEnd);
  });

  it('wires ai_concurrency exec and tags to aiConcurrencyScenario', async () => {
    const options = await loadOptions();
    const aiConcurrency = options.scenarios?.ai_concurrency;

    expect(aiConcurrency).toBeDefined();
    expect(aiConcurrency?.exec).toBe('aiConcurrencyScenario');
    expect(aiConcurrency?.tags?.scenario).toBe('ai_concurrency');
  });
});