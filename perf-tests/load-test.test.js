import { describe, it, expect, vi, beforeEach } from 'vitest';

const httpGetMock = vi.fn();
const httpPostMock = vi.fn();
const checkMock = vi.fn();
const sleepMock = vi.fn();

vi.mock('k6/http', () => ({
  default: {
    get: (...args) => httpGetMock(...args),
    post: (...args) => httpPostMock(...args),
  },
  get: (...args) => httpGetMock(...args),
  post: (...args) => httpPostMock(...args),
}));

vi.mock('k6', () => ({
  check: (...args) => checkMock(...args),
  sleep: (...args) => sleepMock(...args),
  default: {
    check: (...args) => checkMock(...args),
    sleep: (...args) => sleepMock(...args),
  },
}));

// Provide the environment constants used at module scope in load-test.js
globalThis.__ENV = {
  BASE_URL: 'http://test/api/v1',
  AUTH_TOKEN: 'tok',
};

import loadTest, { testHealthCheck, testPostPublishing, options } from './load-test.js';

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

describe('testPostPublishing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    httpPostMock.mockReset();
    checkMock.mockReset();
    sleepMock.mockReset();
    // Default: check returns true so the helper completes normally
    checkMock.mockReturnValue(true);
  });

  it('posts to the tiktok upload endpoint with the expected payload and headers', () => {
    httpPostMock.mockReturnValue({ status: 401 });

    testPostPublishing();

    expect(httpPostMock).toHaveBeenCalledTimes(1);
    const [url, body, params] = httpPostMock.mock.calls[0];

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
      checkMock.mockReset();
      checkMock.mockReturnValue(true);
      httpPostMock.mockReset();
      httpPostMock.mockReturnValue({ status });

      testPostPublishing();

      expect(checkMock).toHaveBeenCalledTimes(1);
      const predicate = checkMock.mock.calls[0][1];
      expect(typeof predicate).toBe('function');
      expect(predicate({ status })).toBe(true);
    }
  });

  it('fails the check for a 500 response', () => {
    httpPostMock.mockReturnValue({ status: 500 });

    testPostPublishing();

    expect(checkMock).toHaveBeenCalledTimes(1);
    const predicate = checkMock.mock.calls[0][1];
    expect(typeof predicate).toBe('function');
    expect(predicate({ status: 500 })).toBe(false);
  });

  it('is exercised by the default scenario function', () => {
    httpPostMock.mockReturnValue({ status: 401 });

    loadTest();

    expect(httpPostMock).toHaveBeenCalled();
    const urls = httpPostMock.mock.calls.map(([url]) => url);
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