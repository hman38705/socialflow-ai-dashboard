import { describe, it, expect, vi, beforeEach } from 'vitest';

// Stub k6 modules so the test runs without a live backend or network access.
vi.mock('k6/http', () => ({
  default: {
    get: vi.fn(() => ({ status: 200, body: '{}', timings: { duration: 1 } })),
    post: vi.fn(() => ({ status: 200, body: '{}', timings: { duration: 1 } })),
  },
  get: vi.fn(() => ({ status: 200, body: '{}', timings: { duration: 1 } })),
  post: vi.fn(() => ({ status: 200, body: '{}', timings: { duration: 1 } })),
}));

vi.mock('k6', () => ({
  check: vi.fn(() => true),
  sleep: vi.fn(),
  group: vi.fn((_name, fn) => fn()),
  fail: vi.fn(),
}));

// k6 exposes __ENV globally; provide an empty object before importing the script.
globalThis.__ENV = globalThis.__ENV || {};

import http from 'k6/http';
import { options, default as defaultFn, aiConcurrencyScenario } from './load-test.js';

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

describe('perf-tests/load-test.js AI endpoint tagging', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('tags the AI request with endpoint:ai', () => {
    // Exercise the AI request path. Prefer the AI scenario helper; fall back to
    // the default function if the helper is not exported.
    if (typeof aiConcurrencyScenario === 'function') {
      aiConcurrencyScenario();
    } else {
      defaultFn();
    }

    const postCalls = http.post.mock.calls;
    expect(postCalls.length).toBeGreaterThan(0);

    const aiCall = postCalls.find(([url]) => String(url).includes('/ai/analyze-image'));
    expect(aiCall, 'expected a POST to /ai/analyze-image').toBeDefined();

    const [, , requestOptions] = aiCall;
    expect(requestOptions).toBeDefined();
    expect(requestOptions.tags).toBeDefined();
    expect(requestOptions.tags.endpoint).toBe('ai');
  });

  it('defines a threshold selector matching the AI request tag', () => {
    if (typeof aiConcurrencyScenario === 'function') {
      aiConcurrencyScenario();
    } else {
      defaultFn();
    }

    const aiCall = http.post.mock.calls.find(([url]) =>
      String(url).includes('/ai/analyze-image')
    );
    expect(aiCall, 'expected a POST to /ai/analyze-image').toBeDefined();

    const tagValue = aiCall[2]?.tags?.endpoint;
    expect(tagValue, 'expected endpoint tag on AI request').toBeTruthy();

    const thresholdKeys = Object.keys(options.thresholds || {});
    const expectedSelector = `http_req_duration{endpoint:${tagValue}}`;
    expect(thresholdKeys).toContain(expectedSelector);
  });
});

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