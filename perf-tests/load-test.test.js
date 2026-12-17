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