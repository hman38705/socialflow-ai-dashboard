/**
 * #1056 — dataPruningJob unit tests
 * Covers: pruning decision logic (enabled/disabled, delete vs archive) and
 * Prometheus metrics emission (filesPrunedTotal, filesArchivedTotal).
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

// ── mock dataPruningService ───────────────────────────────────────────────────
const mockRunDataPruning = jest.fn();
jest.mock('../retention/dataPruningService', () => ({
  runDataPruning: mockRunDataPruning,
}));

// ── mock Prometheus counters ──────────────────────────────────────────────────
const mockFilesPrunedInc = jest.fn();
const mockFilesArchivedInc = jest.fn();
jest.mock('../lib/metrics', () => ({
  filesPrunedTotal: { inc: mockFilesPrunedInc },
  filesArchivedTotal: { inc: mockFilesArchivedInc },
  dataPruningErrorsTotal: { inc: jest.fn() },
}));

// ── mock OpenTelemetry ────────────────────────────────────────────────────────
const mockSpan = {
  setAttributes: jest.fn(),
  setStatus: jest.fn(),
  recordException: jest.fn(),
  end: jest.fn(),
};
jest.mock('@opentelemetry/api', () => ({
  trace: { getTracer: () => ({ startSpan: () => mockSpan }) },
  SpanStatusCode: { OK: 1, ERROR: 2 },
}));

// ── mock BullMQ ───────────────────────────────────────────────────────────────
let capturedProcessor: (() => Promise<any>) | null = null;
const mockQueue = { add: jest.fn(), close: jest.fn() };
const mockWorker = { on: jest.fn(), close: jest.fn() };

jest.mock('bullmq', () => ({
  Queue: jest.fn(() => mockQueue),
  Worker: jest.fn((_name: string, processor: () => Promise<any>) => {
    capturedProcessor = processor;
    return mockWorker;
  }),
}));

// ── alert notifier spy (passed to real runDataPruning as NotificationManager) ───
const mockSendAlert = jest.fn();

// ── mock prisma so service tests never touch a real database ──────────────────
jest.mock('../lib/prisma', () => ({
  prisma: {
    refreshToken: {
      count: jest.fn().mockResolvedValue(0),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    webhookDelivery: {
      count: jest.fn().mockResolvedValue(0),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  },
}));

// ── mock runtime config ───────────────────────────────────────────────────────
const mockGetDataRetentionConfig = jest.fn();
jest.mock('../config/runtime', () => ({
  getRedisConnection: () => ({}),
  getDataRetentionConfig: mockGetDataRetentionConfig,
}));
const mockLoggerWarn = jest.fn();
const mockLoggerError = jest.fn();
jest.mock('../lib/logger', () => ({
  createLogger: () => ({ info: jest.fn(), warn: mockLoggerWarn, error: mockLoggerError }),
}));

import { startDataPruningJob, stopDataPruningJob } from '../jobs/dataPruningJob';

const baseConfig = {
  enabled: true,
  queueName: 'data-pruning',
  scheduleCron: '0 2 * * *',
  mode: 'delete' as const,
  dryRun: false,
  logsRetentionDays: 30,
  analyticsRetentionDays: 90,
  logsPaths: ['/logs'],
  analyticsPaths: ['/analytics'],
  archiveDirectory: '/archive',
  missingPathPolicy: 'warn' as const,
  missingPathAlertThreshold: 2,
};

const originalInProcessEnv = process.env.DATA_PRUNING_IN_PROCESS_ENABLED;

// Start the job once to capture the processor; all processor-level tests share it.
beforeAll(async () => {
  process.env.DATA_PRUNING_IN_PROCESS_ENABLED = 'true';
  mockGetDataRetentionConfig.mockReturnValue(baseConfig);
  await startDataPruningJob();
});

afterAll(async () => {
  await stopDataPruningJob();
  if (originalInProcessEnv === undefined) {
    delete process.env.DATA_PRUNING_IN_PROCESS_ENABLED;
  } else {
    process.env.DATA_PRUNING_IN_PROCESS_ENABLED = originalInProcessEnv;
  }
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGetDataRetentionConfig.mockReturnValue(baseConfig);
});

// ── pruning decision logic ────────────────────────────────────────────────────
describe('dataPruningJob — pruning decision logic', () => {
  it('does not call queue.add when config.enabled is false', async () => {
    mockGetDataRetentionConfig.mockReturnValue({ ...baseConfig, enabled: false });
    mockQueue.add.mockClear();

    await startDataPruningJob();

    expect(mockQueue.add).not.toHaveBeenCalled();
  });

  it('schedules the job with the configured cron pattern', async () => {
    await stopDataPruningJob();
    await startDataPruningJob();

    expect(mockQueue.add).toHaveBeenCalledWith(
      'data-pruning-execution',
      {},
      expect.objectContaining({
        repeat: expect.objectContaining({ pattern: baseConfig.scheduleCron }),
        removeOnComplete: 50,
        removeOnFail: 100,
      }),
    );
  });

  it('calls runDataPruning inside the worker processor', async () => {
    mockRunDataPruning.mockResolvedValue({
      deletedFiles: 3,
      archivedFiles: 0,
      scannedFiles: 10,
      errors: [],
    });

    await capturedProcessor!();

    expect(mockRunDataPruning).toHaveBeenCalledTimes(1);
  });

  it('registers completed and failed event listeners on the worker', async () => {
    await stopDataPruningJob();
    await startDataPruningJob();

    expect(mockWorker.on).toHaveBeenCalledWith('completed', expect.any(Function));
    expect(mockWorker.on).toHaveBeenCalledWith('failed', expect.any(Function));
  });
});

// ── Prometheus metrics emission ───────────────────────────────────────────────
describe('dataPruningJob — Prometheus metrics emission', () => {
  it('increments filesPrunedTotal by the number of deleted files', async () => {
    mockRunDataPruning.mockResolvedValue({
      deletedFiles: 7,
      archivedFiles: 0,
      scannedFiles: 20,
      errors: [],
    });

    await capturedProcessor!();

    expect(mockFilesPrunedInc).toHaveBeenCalledWith(7);
  });

  it('increments filesArchivedTotal by the number of archived files', async () => {
    mockRunDataPruning.mockResolvedValue({
      deletedFiles: 0,
      archivedFiles: 4,
      scannedFiles: 15,
      errors: [],
    });

    await capturedProcessor!();

    expect(mockFilesArchivedInc).toHaveBeenCalledWith(4);
  });

  it('increments both counters independently when both actions occur', async () => {
    mockRunDataPruning.mockResolvedValue({
      deletedFiles: 2,
      archivedFiles: 5,
      scannedFiles: 10,
      errors: [],
    });

    await capturedProcessor!();

    expect(mockFilesPrunedInc).toHaveBeenCalledWith(2);
    expect(mockFilesArchivedInc).toHaveBeenCalledWith(5);
  });

  it('increments counters with zero when no files were processed', async () => {
    mockRunDataPruning.mockResolvedValue({
      deletedFiles: 0,
      archivedFiles: 0,
      scannedFiles: 5,
      errors: [],
    });

    await capturedProcessor!();

    expect(mockFilesPrunedInc).toHaveBeenCalledWith(0);
    expect(mockFilesArchivedInc).toHaveBeenCalledWith(0);
  });
});

// ── real service & validateEnv for missing-path policy tests (#1970) ──────────
const { runDataPruning: realRunDataPruning } = jest.requireActual('../retention/dataPruningService') as typeof import('../retention/dataPruningService');
const { validateEnv } = jest.requireActual('../config/config') as typeof import('../config/config');

const baseEnvForValidation: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  JWT_SECRET: 'ci-test-secret-32-characters-long',
  JWT_REFRESH_SECRET: 'ci-refresh-secret-32-characters!!',
  CSRF_SECRET: 'ci-csrf-secret-32-characters-long',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  STRIPE_SECRET_KEY: 'sk_test_dummy_key',
  STRIPE_WEBHOOK_SECRET: 'whsec_dummy_secret',
  TWITTER_API_KEY: 'test-key',
  TWITTER_API_SECRET: 'test-secret',
};

const makeOldFile = (dir: string, filename: string, ageDays: number = 10): string => {
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, filename);
  fs.writeFileSync(filePath, 'stale-data', 'utf8');
  const past = new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000);
  fs.utimesSync(filePath, past, past);
  return filePath;
};

// ── missing-path policy modes & defaults (#1970) ──────────────────────────────
describe('dataPruningService — missing-path retention policy modes (#1970)', () => {
  const ENV_KEY = 'DATA_RETENTION_MISSING_PATH_POLICY';
  const notificationManager = { sendAlert: mockSendAlert };

  it('defaults DATA_RETENTION_MISSING_PATH_POLICY to warn when unset', () => {
    const parsed = validateEnv(baseEnvForValidation);
    expect(parsed.DATA_RETENTION_MISSING_PATH_POLICY).toBe('warn');
  });

  it.each(['warn', 'fail', 'ignore'] as const)(
    'parses explicit DATA_RETENTION_MISSING_PATH_POLICY=%s override via validateEnv',
    (mode) => {
      const parsed = validateEnv({ ...baseEnvForValidation, [ENV_KEY]: mode });
      expect(parsed.DATA_RETENTION_MISSING_PATH_POLICY).toBe(mode);
    },
  );

  it.each([
    {
      policy: 'warn' as const,
      shouldReject: false,
      expectWarn: true,
      expectError: false,
      expectAlertCalls: 1,
      expectDeleted: 1,
    },
    {
      policy: 'fail' as const,
      shouldReject: true,
      expectWarn: false,
      expectError: true,
      expectAlertCalls: 0,
      expectDeleted: 0,
    },
    {
      policy: 'ignore' as const,
      shouldReject: false,
      expectWarn: false,
      expectError: false,
      expectAlertCalls: 0,
      expectDeleted: 1,
    },
  ])(
    'enforces $policy outcome for a missing retention path',
    async ({ policy, shouldReject, expectWarn, expectError, expectAlertCalls, expectDeleted }) => {
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'socialflow-retention-'));
      try {
        const missingLogsDir = path.join(tmpRoot, 'missing-logs');
        const analyticsDir = path.join(tmpRoot, 'analytics');
        const staleFile = makeOldFile(analyticsDir, 'old-analytics.json', 10);

        mockGetDataRetentionConfig.mockReturnValue({
          ...baseConfig,
          mode: 'delete',
          enabled: true,
          dryRun: false,
          logsRetentionDays: 1,
          analyticsRetentionDays: 1,
          logsPaths: [missingLogsDir],
          analyticsPaths: [analyticsDir],
          archiveDirectory: path.join(tmpRoot, 'archive'),
          missingPathPolicy: policy,
          missingPathAlertThreshold: 1,
        });

        const runPromise = realRunDataPruning(undefined, notificationManager, false);

        if (shouldReject) {
          await expect(runPromise).rejects.toThrow(`Retention path does not exist: ${missingLogsDir}`);
          expect(fs.existsSync(staleFile)).toBe(true);
        } else {
          const summary = await runPromise;
          expect(summary.deletedFiles).toBe(expectDeleted);
          expect(summary.byCategory.logs.missingPaths).toEqual([missingLogsDir]);
          expect(fs.existsSync(staleFile)).toBe(expectDeleted === 0);
        }

        if (expectWarn) {
          expect(mockLoggerWarn).toHaveBeenCalledWith(
            'Retention path does not exist, skipping target',
            expect.objectContaining({ category: 'logs', path: missingLogsDir }),
          );
        } else {
          expect(mockLoggerWarn).not.toHaveBeenCalled();
        }

        if (expectError) {
          expect(mockLoggerError).toHaveBeenCalledWith(
            `Retention path does not exist: ${missingLogsDir}`,
            expect.objectContaining({ category: 'logs', path: missingLogsDir }),
          );
        } else {
          expect(mockLoggerError).not.toHaveBeenCalled();
        }

        expect(mockSendAlert).toHaveBeenCalledTimes(expectAlertCalls);
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    },
  );
});

// ── missing-path alert threshold boundary ─────────────────────────────────────
describe('dataPruningService — missing-path alert threshold (#1970)', () => {
  const notificationManager = { sendAlert: mockSendAlert };

  it('does not send an alert when missing paths (1) are one below threshold (2)', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'socialflow-threshold-'));
    try {
      const missingLogs = path.join(tmpRoot, 'missing-logs');
      const existingAnalytics = path.join(tmpRoot, 'analytics');
      fs.mkdirSync(existingAnalytics, { recursive: true });

      mockGetDataRetentionConfig.mockReturnValue({
        ...baseConfig,
        mode: 'delete',
        enabled: true,
        logsPaths: [missingLogs],
        analyticsPaths: [existingAnalytics],
        missingPathPolicy: 'warn',
        missingPathAlertThreshold: 2,
      });

      await realRunDataPruning(undefined, notificationManager, false);

      expect(mockSendAlert).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('sends exactly one alert with missing paths when count meets threshold (2 === 2)', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'socialflow-threshold-'));
    try {
      const missingLogs = path.join(tmpRoot, 'missing-logs');
      const missingAnalytics = path.join(tmpRoot, 'missing-analytics');

      mockGetDataRetentionConfig.mockReturnValue({
        ...baseConfig,
        mode: 'delete',
        enabled: true,
        logsPaths: [missingLogs],
        analyticsPaths: [missingAnalytics],
        missingPathPolicy: 'warn',
        missingPathAlertThreshold: 2,
      });

      await realRunDataPruning(undefined, notificationManager, false);

      expect(mockSendAlert).toHaveBeenCalledTimes(1);
      const alert = mockSendAlert.mock.calls[0][0];
      expect(alert.details.missingPaths).toContain(missingLogs);
      expect(alert.details.missingPaths).toContain(missingAnalytics);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('resets the missing-path count per run rather than accumulating across runs', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'socialflow-threshold-'));
    try {
      const missingLogs = path.join(tmpRoot, 'missing-logs');
      const existingAnalytics = path.join(tmpRoot, 'analytics');
      fs.mkdirSync(existingAnalytics, { recursive: true });

      mockGetDataRetentionConfig.mockReturnValue({
        ...baseConfig,
        mode: 'delete',
        enabled: true,
        logsPaths: [missingLogs],
        analyticsPaths: [existingAnalytics],
        missingPathPolicy: 'warn',
        missingPathAlertThreshold: 2,
      });

      await realRunDataPruning(undefined, notificationManager, false);
      await realRunDataPruning(undefined, notificationManager, false);

      expect(mockSendAlert).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

// ── dataPruningJob failure path propagates rejection ───────────────────────────
describe('dataPruningJob — missing-path failure propagation', () => {
  it('records exception and marks span ERROR when runDataPruning rejects', async () => {
    const missingPathError = new Error('Retention path does not exist: /logs/missing');
    mockRunDataPruning.mockRejectedValue(missingPathError);

    await expect(capturedProcessor!()).rejects.toThrow('Retention path does not exist');

    expect(mockSpan.recordException).toHaveBeenCalledWith(missingPathError);
    expect(mockSpan.setStatus).toHaveBeenCalledWith(
      expect.objectContaining({ code: 2 }), // SpanStatusCode.ERROR
    );
  });
});

// ── OpenTelemetry span lifecycle ──────────────────────────────────────────────
describe('dataPruningJob — OpenTelemetry span lifecycle', () => {
  it('sets span status to OK after a successful pruning run', async () => {
    mockRunDataPruning.mockResolvedValue({
      deletedFiles: 1,
      archivedFiles: 0,
      scannedFiles: 3,
      errors: [],
    });

    await capturedProcessor!();

    expect(mockSpan.setStatus).toHaveBeenCalledWith({ code: 1 }); // SpanStatusCode.OK
  });

  it('sets span attributes with file counts and error count', async () => {
    mockRunDataPruning.mockResolvedValue({
      deletedFiles: 3,
      archivedFiles: 2,
      scannedFiles: 8,
      errors: [{ filePath: '/logs/old.log', reason: 'permission denied' }],
    });

    await capturedProcessor!();

    expect(mockSpan.setAttributes).toHaveBeenCalledWith({
      'pruning.deleted_files': 3,
      'pruning.archived_files': 2,
      'pruning.scanned_files': 8,
      'pruning.error_count': 1,
    });
  });

  it('always ends the span after a successful run (finally block)', async () => {
    mockRunDataPruning.mockResolvedValue({
      deletedFiles: 0,
      archivedFiles: 0,
      scannedFiles: 0,
      errors: [],
    });

    await capturedProcessor!();

    expect(mockSpan.end).toHaveBeenCalledTimes(1);
  });

  it('records exception on span and re-throws when runDataPruning throws', async () => {
    const boom = new Error('disk full');
    mockRunDataPruning.mockRejectedValue(boom);

    await expect(capturedProcessor!()).rejects.toThrow('disk full');

    expect(mockSpan.recordException).toHaveBeenCalledWith(boom);
    expect(mockSpan.setStatus).toHaveBeenCalledWith({ code: 2, message: 'disk full' }); // ERROR
  });

  it('always ends the span even when runDataPruning throws (finally block)', async () => {
    mockRunDataPruning.mockRejectedValue(new Error('io error'));

    await expect(capturedProcessor!()).rejects.toThrow();

    expect(mockSpan.end).toHaveBeenCalledTimes(1);
  });
});
