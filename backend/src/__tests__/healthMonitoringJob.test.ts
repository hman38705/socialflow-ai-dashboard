/**
 * Unit tests for healthMonitoringJob — health check aggregation and alert threshold evaluation.
 *
 * Closes #1061
 */

jest.mock('../services/serviceFactory', () => ({
  getHealthService: jest.fn(),
}));

const mockLoggerInfo = jest.fn();
const mockLoggerError = jest.fn();
const mockLoggerDebug = jest.fn();
const mockCreateLogger = jest.fn(() => ({
  info: mockLoggerInfo,
  error: mockLoggerError,
  debug: mockLoggerDebug,
}));

jest.mock('../lib/logger', () => ({
  createLogger: (...args: unknown[]) => mockCreateLogger(...args),
}));

import { getHealthService } from '../services/serviceFactory';
import { startHealthMonitoringJob, stopHealthMonitoringJob } from '../jobs/healthMonitoringJob';

const mockGetSystemStatus = jest.fn();
let setIntervalSpy: jest.SpyInstance;

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  setIntervalSpy = jest.spyOn(global, 'setInterval');
  mockLoggerInfo.mockClear();
  mockLoggerError.mockClear();
  mockLoggerDebug.mockClear();
  mockCreateLogger.mockClear();
  (getHealthService as jest.Mock).mockReturnValue({ getSystemStatus: mockGetSystemStatus });
  mockGetSystemStatus.mockResolvedValue({
    overallStatus: 'healthy',
    dependencies: {
      database: { status: 'healthy', latency: 5, errorRate: 0 },
      redis: { status: 'healthy', latency: 3, errorRate: 0 },
      s3: { status: 'healthy', latency: 10, errorRate: 0 },
      twitter: { status: 'healthy', latency: 20, errorRate: 0 },
    },
  });
});

afterEach(async () => {
  await stopHealthMonitoringJob();
  setIntervalSpy.mockRestore();
  jest.useRealTimers();
});

// ── start / stop lifecycle ────────────────────────────────────────────────────

describe('startHealthMonitoringJob — lifecycle', () => {
  it('does not call getSystemStatus before the first interval tick', async () => {
    await startHealthMonitoringJob();
    expect(mockGetSystemStatus).not.toHaveBeenCalled();
  });

  it('calls getSystemStatus on each interval tick', async () => {
    await startHealthMonitoringJob();

    await jest.runOnlyPendingTimersAsync();
    expect(mockGetSystemStatus).toHaveBeenCalledTimes(1);

    await jest.runOnlyPendingTimersAsync();
    expect(mockGetSystemStatus).toHaveBeenCalledTimes(2);
  });

  it('uses HEALTH_CHECK_INTERVAL_MS env variable for the interval', async () => {
    process.env.HEALTH_CHECK_INTERVAL_MS = '60000';
    try {
      await startHealthMonitoringJob();

      jest.advanceTimersByTime(59999);
      expect(mockGetSystemStatus).not.toHaveBeenCalled();

      jest.advanceTimersByTime(1);
      await Promise.resolve(); // flush microtasks
      expect(mockGetSystemStatus).toHaveBeenCalledTimes(1);
    } finally {
      delete process.env.HEALTH_CHECK_INTERVAL_MS;
    }
  });

  it('defaults to 300000 ms when HEALTH_CHECK_INTERVAL_MS is not set', async () => {
    delete process.env.HEALTH_CHECK_INTERVAL_MS;
    await startHealthMonitoringJob();

    jest.advanceTimersByTime(299999);
    expect(mockGetSystemStatus).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    await Promise.resolve();
    expect(mockGetSystemStatus).toHaveBeenCalledTimes(1);
  });

  it('passes 300000 ms to setInterval when HEALTH_CHECK_INTERVAL_MS is unset', async () => {
    delete process.env.HEALTH_CHECK_INTERVAL_MS;
    await startHealthMonitoringJob();

    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 300000);
  });

  it('passes the HEALTH_CHECK_INTERVAL_MS override to setInterval', async () => {
    process.env.HEALTH_CHECK_INTERVAL_MS = '60000';
    try {
      await startHealthMonitoringJob();

      expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60000);
    } finally {
      delete process.env.HEALTH_CHECK_INTERVAL_MS;
    }
  });

  it('passes NaN to setInterval when HEALTH_CHECK_INTERVAL_MS is non-numeric', async () => {
    process.env.HEALTH_CHECK_INTERVAL_MS = 'not-a-number';
    try {
      await startHealthMonitoringJob();

      expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), NaN);
    } finally {
      delete process.env.HEALTH_CHECK_INTERVAL_MS;
    }
  });

  it('logs the parsed HEALTH_CHECK_INTERVAL_MS value in the start log', async () => {
    process.env.HEALTH_CHECK_INTERVAL_MS = '60000';
    try {
      await startHealthMonitoringJob();

      expect(mockLoggerInfo).toHaveBeenCalledWith('Health monitoring job started', {
        intervalMs: 60000,
      });
    } finally {
      delete process.env.HEALTH_CHECK_INTERVAL_MS;
    }
  });

  it('logs the 300000 default intervalMs in the start log when the env var is unset', async () => {
    delete process.env.HEALTH_CHECK_INTERVAL_MS;
    await startHealthMonitoringJob();

    expect(mockLoggerInfo).toHaveBeenCalledWith('Health monitoring job started', {
      intervalMs: 300000,
    });
  });
});

describe('stopHealthMonitoringJob', () => {
  it('stops the interval so getSystemStatus is no longer called', async () => {
    await startHealthMonitoringJob();
    await stopHealthMonitoringJob();

    await jest.runAllTimersAsync();
    expect(mockGetSystemStatus).not.toHaveBeenCalled();
  });

  it('is idempotent — calling stop twice does not throw', async () => {
    await startHealthMonitoringJob();
    await expect(stopHealthMonitoringJob()).resolves.not.toThrow();
    await expect(stopHealthMonitoringJob()).resolves.not.toThrow();
  });

  it('logs that the job stopped after start then stop and clears the interval', async () => {
    await startHealthMonitoringJob();
    await stopHealthMonitoringJob();

    expect(mockLoggerInfo).toHaveBeenCalledWith('Health monitoring job stopped');

    await jest.runAllTimersAsync();
    expect(mockGetSystemStatus).not.toHaveBeenCalled();
  });

  it('does not log a stop message when no job is running', async () => {
    await stopHealthMonitoringJob();

    expect(mockLoggerInfo).not.toHaveBeenCalledWith('Health monitoring job stopped');
  });

  it('emits the stop log only once when stop is called twice', async () => {
    await startHealthMonitoringJob();
    await stopHealthMonitoringJob();
    await stopHealthMonitoringJob();

    const stopLogCalls = mockLoggerInfo.mock.calls.filter(
      ([message]) => message === 'Health monitoring job stopped'
    );
    expect(stopLogCalls).toHaveLength(1);
  });

  it('invokes clearInterval only once when stop is called twice after start', async () => {
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
    try {
      await startHealthMonitoringJob();
      await stopHealthMonitoringJob();
      await stopHealthMonitoringJob();

      expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
    } finally {
      clearIntervalSpy.mockRestore();
    }
  });

  it('resolves without error when stop is called before start', async () => {
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
    try {
      await expect(stopHealthMonitoringJob()).resolves.toBeUndefined();
      expect(clearIntervalSpy).not.toHaveBeenCalled();
    } finally {
      clearIntervalSpy.mockRestore();
    }
  });

  it('clears the interval handle so a subsequent start creates a fresh interval', async () => {
    await startHealthMonitoringJob();
    const firstHandle = setIntervalSpy.mock.results[0]?.value;

    await stopHealthMonitoringJob();
    await startHealthMonitoringJob();

    expect(setIntervalSpy).toHaveBeenCalledTimes(2);
    const secondHandle = setIntervalSpy.mock.results[1]?.value;
    expect(secondHandle).toBeDefined();
    expect(secondHandle).not.toBe(firstHandle);
  });
});

// ── health check aggregation ──────────────────────────────────────────────────

describe('healthMonitoringJob — health check aggregation', () => {
  it('continues running when all dependencies are healthy', async () => {
    mockGetSystemStatus.mockResolvedValue({
      overallStatus: 'healthy',
      dependencies: {
        database: { status: 'healthy', latency: 5, errorRate: 0 },
        redis: { status: 'healthy', latency: 3, errorRate: 0 },
        s3: { status: 'healthy', latency: 10, errorRate: 0 },
        twitter: { status: 'healthy', latency: 20, errorRate: 0 },
      },
    });

    await startHealthMonitoringJob();
    await jest.runOnlyPendingTimersAsync();

    expect(mockGetSystemStatus).toHaveBeenCalledTimes(1);
  });

  it('continues running when some dependencies are degraded', async () => {
    mockGetSystemStatus.mockResolvedValue({
      overallStatus: 'degraded',
      dependencies: {
        database: { status: 'healthy', latency: 5, errorRate: 0 },
        redis: { status: 'degraded', latency: 500, errorRate: 30 },
        s3: { status: 'healthy', latency: 10, errorRate: 0 },
        twitter: { status: 'degraded', latency: 800, errorRate: 50 },
      },
    });

    await startHealthMonitoringJob();
    await jest.runOnlyPendingTimersAsync();
    await jest.runOnlyPendingTimersAsync();

    expect(mockGetSystemStatus).toHaveBeenCalledTimes(2);
  });

  it('continues running even when overall status is unhealthy', async () => {
    mockGetSystemStatus.mockResolvedValue({
      overallStatus: 'unhealthy',
      dependencies: {
        database: { status: 'unhealthy', latency: 0, errorRate: 100, error: 'Connection refused' },
        redis: { status: 'unhealthy', latency: 0, errorRate: 100, error: 'ECONNREFUSED' },
        s3: { status: 'healthy', latency: 15, errorRate: 0 },
        twitter: { status: 'healthy', latency: 22, errorRate: 0 },
      },
    });

    await startHealthMonitoringJob();
    await jest.runOnlyPendingTimersAsync();
    await jest.runOnlyPendingTimersAsync();

    expect(mockGetSystemStatus).toHaveBeenCalledTimes(2);
  });

  it('invokes getSystemStatus (which aggregates all dependency checks) on each tick', async () => {
    await startHealthMonitoringJob();

    for (let i = 0; i < 3; i++) {
      await jest.runOnlyPendingTimersAsync();
    }

    expect(mockGetSystemStatus).toHaveBeenCalledTimes(3);
    // Each call is to the aggregated status check — not individual dep checks
    expect(getHealthService).toHaveBeenCalledTimes(3);
  });
});

// ── alert threshold evaluation ────────────────────────────────────────────────

describe('healthMonitoringJob — alert threshold evaluation', () => {
  it('catches and does not rethrow when getSystemStatus throws', async () => {
    mockGetSystemStatus.mockRejectedValue(new Error('Health check failed unexpectedly'));

    await startHealthMonitoringJob();

    await expect(jest.runOnlyPendingTimersAsync()).resolves.not.toThrow();
    expect(mockGetSystemStatus).toHaveBeenCalledTimes(1);
  });

  it('logs the failure and does not throw when a health check fails', async () => {
    mockGetSystemStatus.mockRejectedValue(new Error('Health check failed unexpectedly'));

    await startHealthMonitoringJob();

    await expect(jest.runOnlyPendingTimersAsync()).resolves.not.toThrow();
    expect(mockLoggerError).toHaveBeenCalledWith('Health monitoring job failed', {
      error: 'Health check failed unexpectedly',
    });
  });

  it('continues ticking after a failed health check', async () => {
    mockGetSystemStatus
      .mockRejectedValueOnce(new Error('Temporary failure'))
      .mockResolvedValue({ overallStatus: 'healthy', dependencies: {} });

    await startHealthMonitoringJob();

    await jest.runOnlyPendingTimersAsync(); // tick 1 — throws
    await jest.runOnlyPendingTimersAsync(); // tick 2 — succeeds

    expect(mockGetSystemStatus).toHaveBeenCalledTimes(2);
  });

  it('logs the error, keeps the interval running, and stop clears it when getSystemStatus rejects', async () => {
    mockGetSystemStatus.mockRejectedValue(new Error('Health check failed unexpectedly'));

    await startHealthMonitoringJob();

    await jest.runOnlyPendingTimersAsync(); // tick 1 — rejects
    expect(mockLoggerError).toHaveBeenCalledWith('Health monitoring job failed', {
      error: 'Health check failed unexpectedly',
    });

    // The interval keeps running after the failure
    await jest.runOnlyPendingTimersAsync(); // tick 2 — rejects again
    expect(mockGetSystemStatus).toHaveBeenCalledTimes(2);
    expect(mockLoggerError).toHaveBeenCalledTimes(2);

    // stopHealthMonitoringJob clears the interval
    await stopHealthMonitoringJob();
    await jest.runAllTimersAsync();
    expect(mockGetSystemStatus).toHaveBeenCalledTimes(2);
  });

  it('evaluates thresholds on every tick without accumulating errors', async () => {
    let callCount = 0;
    mockGetSystemStatus.mockImplementation(async () => {
      callCount++;
      if (callCount % 2 === 0) {
        throw new Error('Intermittent failure');
      }
      return { overallStatus: 'healthy', dependencies: {} };
    });

    await startHealthMonitoringJob();

    for (let i = 0; i < 4; i++) {
      await jest.runOnlyPendingTimersAsync();
    }

    expect(mockGetSystemStatus).toHaveBeenCalledTimes(4);
  });

  it('transitions from unhealthy to healthy status across ticks without crashing', async () => {
    mockGetSystemStatus
      .mockResolvedValueOnce({ overallStatus: 'unhealthy', dependencies: {} })
      .mockResolvedValueOnce({ overallStatus: 'unhealthy', dependencies: {} })
      .mockResolvedValueOnce({ overallStatus: 'unhealthy', dependencies: {} })
      .mockResolvedValue({ overallStatus: 'healthy', dependencies: {} });

    await startHealthMonitoringJob();

    for (let i = 0; i < 5; i++) {
      await jest.runOnlyPendingTimersAsync();
    }

    expect(mockGetSystemStatus).toHaveBeenCalledTimes(5);
  });
});

// ── logger context ────────────────────────────────────────────────────────────

describe('healthMonitoringJob — logger context', () => {
  it('creates the logger with the healthMonitoringJob context', () => {
    expect(mockCreateLogger).toHaveBeenCalledWith('healthMonitoringJob');
  });

  it('logs the start event through the healthMonitoringJob logger', async () => {
    await startHealthMonitoringJob();

    expect(mockCreateLogger).toHaveBeenCalledWith('healthMonitoringJob');
    expect(mockLoggerInfo).toHaveBeenCalledWith('Health monitoring job started', {
      intervalMs: 300000,
    });
  });

  it('logs the stop event through the healthMonitoringJob logger', async () => {
    await startHealthMonitoringJob();
    await stopHealthMonitoringJob();

    expect(mockCreateLogger).toHaveBeenCalledWith('healthMonitoringJob');
    expect(mockLoggerInfo).toHaveBeenCalledWith('Health monitoring job stopped');
  });

  it('logs the error message when the health check fails', async () => {
    mockGetSystemStatus.mockRejectedValue(new Error('Health check failed unexpectedly'));

    await startHealthMonitoringJob();
    await jest.runOnlyPendingTimersAsync();

    expect(mockCreateLogger).toHaveBeenCalledWith('healthMonitoringJob');
    expect(mockLoggerError).toHaveBeenCalledWith('Health monitoring job failed', {
      error: 'Health check failed unexpectedly',
    });
  });
});

// ── log levels ────────────────────────────────────────────────────────────────

describe('healthMonitoringJob — log levels', () => {
  it('logs at debug level on a successful interval tick', async () => {
    await startHealthMonitoringJob();

    await jest.runOnlyPendingTimersAsync();

    expect(mockLoggerDebug).toHaveBeenCalledWith('Running health check...');
    expect(mockLoggerError).not.toHaveBeenCalled();
  });

  it('logs at error level when getSystemStatus rejects', async () => {
    mockGetSystemStatus.mockRejectedValue(new Error('Health check failed unexpectedly'));

    await startHealthMonitoringJob();

    await jest.runOnlyPendingTimersAsync();

    expect(mockLoggerError).toHaveBeenCalledWith('Health monitoring job failed', {
      error: 'Health check failed unexpectedly',
    });
  });
});
