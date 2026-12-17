import { describe, it, expect, vi, beforeEach } from 'vitest';
import { options } from './load-test.js';

const httpGetMock = vi.fn();
const checkMock = vi.fn();

vi.mock('k6/http', () => ({
  default: {
    get: (...args) => httpGetMock(...args),
  },
  get: (...args) => httpGetMock(...args),
}));

vi.mock('k6', () => ({
  check: (...args) => checkMock(...args),
  sleep: vi.fn(),
  default: {
    check: (...args) => checkMock(...args),
    sleep: vi.fn(),
  },
}));

import { testHealthCheck } from './load-test.js';

describe('testHealthCheck', () => {
  beforeEach(() => {
    httpGetMock.mockReset();
    checkMock.mockReset();
  });

  it('requests /health with the endpoint:health tag', () => {
    httpGetMock.mockReturnValue({ status: 200 });
    checkMock.mockReturnValue(true);

    testHealthCheck();

    expect(httpGetMock).toHaveBeenCalledTimes(1);
    const [url, options] = httpGetMock.mock.calls[0];
    expect(String(url).endsWith('/health')).toBe(true);
    expect(options).toBeDefined();
    expect(options.tags).toEqual({ endpoint: 'health' });
  });

  it('passes a check that succeeds for a 200 response', () => {
    httpGetMock.mockReturnValue({ status: 200 });
    checkMock.mockReturnValue(true);

    testHealthCheck();

    expect(checkMock).toHaveBeenCalledTimes(1);
    const [response, checkFn] = checkMock.mock.calls[0];
    expect(response.status).toBe(200);
    expect(typeof checkFn).toBe('function');
    expect(checkFn(response)).toBe(true);
  });

  it('fails the check when the response status is not 200', () => {
    httpGetMock.mockReturnValue({ status: 500 });
    checkMock.mockReturnValue(false);

    testHealthCheck();

    expect(checkMock).toHaveBeenCalledTimes(1);
    const [response, checkFn] = checkMock.mock.calls[0];
    expect(response.status).toBe(500);
    expect(typeof checkFn).toBe('function');
    expect(checkFn(response)).toBe(false);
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