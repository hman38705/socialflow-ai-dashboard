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
import loadTest, { testPostPublishing } from './load-test.js';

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