import { describe, it, expect, vi, beforeEach } from 'vitest';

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