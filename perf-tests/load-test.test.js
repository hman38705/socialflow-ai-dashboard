import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock k6 modules before importing the load test script
vi.mock('k6/http', () => ({
  default: {
    post: vi.fn(),
    get: vi.fn(),
  },
  post: vi.fn(),
  get: vi.fn(),
}));

vi.mock('k6', () => ({
  default: vi.fn(),
  check: vi.fn(),
  sleep: vi.fn(),
}));

// Provide the environment constants used at module scope in load-test.js
globalThis.__ENV = {
  BASE_URL: 'http://test/api/v1',
  AUTH_TOKEN: 'tok',
};

import http from 'k6/http';
import { check, sleep } from 'k6';

// Import the load test module after mocks and globals are in place
import loadTest, { testPostPublishing, options } from './load-test.js';

describe('testPostPublishing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    http.post.mockReset();
    check.mockReset();
    sleep.mockReset();
    // Default: check returns true so the helper completes normally
    check.mockReturnValue(true);
  });

  it('posts to the tiktok upload endpoint with the expected payload and headers', () => {
    http.post.mockReturnValue({ status: 401 });

    testPostPublishing();

    expect(http.post).toHaveBeenCalledTimes(1);
    const [url, body, params] = http.post.mock.calls[0];

    expect(url).toMatch(/\/tiktok\/upload$/);
    expect(url).toBe('http://test/api/v1/tiktok/upload');

    expect(params).toBeDefined();
    expect(params.method).toBe('POST');

    const payload = typeof body === 'string' ? JSON.parse(body) : body;
    expect(payload).toMatchObject({
      title: 'k6 perf test post',
      videoUrl: 'https://example.com/test.mp4',
    });

    expect(params.headers).toBeDefined();
    expect(params.headers.Authorization).toBe('Bearer tok');
    expect(params.headers['Content-Type']).toBe('application/json');

    expect(params.tags).toBeDefined();
    expect(params.tags.name).toBe('post_publishing');
  });

  it('accepts 401 and 403 responses as expected', () => {
    for (const status of [401, 403]) {
      check.mockReset();
      check.mockReturnValue(true);
      http.post.mockReset();
      http.post.mockReturnValue({ status });

      testPostPublishing();

      expect(check).toHaveBeenCalledTimes(1);
      const predicate = check.mock.calls[0][1];
      expect(typeof predicate).toBe('function');
      expect(predicate({ status })).toBe(true);
    }
  });

  it('fails the check for a 500 response', () => {
    http.post.mockReturnValue({ status: 500 });

    testPostPublishing();

    expect(check).toHaveBeenCalledTimes(1);
    const predicate = check.mock.calls[0][1];
    expect(typeof predicate).toBe('function');
    expect(predicate({ status: 500 })).toBe(false);
  });

  it('is exercised by the default scenario function', () => {
    http.post.mockReturnValue({ status: 401 });

    loadTest();

    expect(http.post).toHaveBeenCalled();
    const urls = http.post.mock.calls.map(([url]) => url);
    expect(urls.some((url) => /\/tiktok\/upload$/.test(url))).toBe(true);
  });
});

const DURATION_UNITS = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
};

function parseDuration(duration) {
  if (typeof duration === 'number') {
    return duration;
  }

  if (typeof duration !== 'string' || duration.trim() === '') {
    throw new Error(`Invalid k6 duration: ${duration}`);
  }

  const matches = [...duration.trim().matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)];
  const consumed = matches.map((match) => match[0]).join('');

  if (matches.length === 0 || consumed !== duration.trim()) {
    throw new Error(`Invalid k6 duration: ${duration}`);
  }

  return matches.reduce(
    (total, [, value, unit]) => total + Number(value) * DURATION_UNITS[unit],
    0,
  );
}

function getScenarioStartTime(scenario) {
  return scenario.startTime ? parseDuration(scenario.startTime) : 0;
}

function getScenarioDuration(scenario) {
  if (Array.isArray(scenario.stages)) {
    return scenario.stages.reduce(
      (total, stage) => total + parseDuration(stage.duration),
      0,
    );
  }

  if (scenario.duration !== undefined) {
    return parseDuration(scenario.duration);
  }

  throw new Error('Scenario has neither stages nor duration');
}

function getScenarioEndTime(scenario) {
  return getScenarioStartTime(scenario) + getScenarioDuration(scenario);
}

describe('k6 scenario start offsets', () => {
  const scenarios = options.scenarios;

  it('parses k6 duration strings', () => {
    expect(parseDuration('30s')).toBe(30 * 1000);
    expect(parseDuration('1m')).toBe(60 * 1000);
    expect(parseDuration('5m40s')).toBe((5 * 60 + 40) * 1000);
    expect(parseDuration('1h2m3s')).toBe((60 * 60 + 2 * 60 + 3) * 1000);
  });

  it('starts the load scenario at or after the smoke scenario ends', () => {
    const smokeEnd = getScenarioEndTime(scenarios.smoke);
    const loadStart = getScenarioStartTime(scenarios.load);

    expect(loadStart).toBeGreaterThanOrEqual(smokeEnd);
  });

  it('starts the ai_concurrency scenario at or after the load scenario ends', () => {
    const loadEnd = getScenarioEndTime(scenarios.load);
    const aiConcurrencyStart = getScenarioStartTime(scenarios.ai_concurrency);

    expect(aiConcurrencyStart).toBeGreaterThanOrEqual(loadEnd);
  });
});