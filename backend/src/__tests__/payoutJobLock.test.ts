/**
 * Distributed lock tests for the payout job (issue #2182).
 *
 * Exercises the real LockService.withLock implementation (not the unit-project
 * moduleNameMapper stub) so that lock acquisition, release on success, release
 * on throw and the contended-lock path are all asserted end to end.
 *
 * Closes #2182
 */

jest.mock('ioredis');
jest.mock('redlock');

jest.mock('../queues/queueManager', () => ({
  queueManager: {
    createQueue: jest.fn(() => ({ name: 'payout' })),
    createWorker: jest.fn(),
    addJob: jest.fn().mockResolvedValue('job-id'),
    addBulkJobs: jest.fn().mockResolvedValue([]),
  },
}));

const mockPayoutTransactionFindUnique = jest.fn();
const mockPayoutTransactionCreate = jest.fn();
const mockPayoutTransactionUpdate = jest.fn();
const mockPayoutFailureCreate = jest.fn();

jest.mock('../lib/prisma', () => ({
  prisma: {
    payoutTransaction: {
      findUnique: mockPayoutTransactionFindUnique,
      create: mockPayoutTransactionCreate,
      update: mockPayoutTransactionUpdate,
    },
    payoutFailure: {
      create: mockPayoutFailureCreate,
    },
  },
}));

jest.mock('../lib/metrics', () => ({
  payoutJobAttemptedTotal: { inc: jest.fn() },
  payoutJobSucceededTotal: { inc: jest.fn() },
  payoutJobFailedTotal: { inc: jest.fn() },
  payoutJobDurationSeconds: { startTimer: jest.fn(() => jest.fn()) },
}));

import Redlock from 'redlock';
import { Job } from 'bullmq';
import { PayoutJobData } from '../queues/payoutQueue';

// ── Redlock mock helpers ────────────────────────────────────────────────────

const mockUnlock = jest.fn().mockResolvedValue(undefined);
const mockExtend = jest.fn();
const mockRedlockLock = jest.fn();

function makeFakeLock() {
  return { extend: mockExtend, unlock: mockUnlock };
}

/**
 * Load payoutJob with the real LockService implementation. The `unit` jest
 * project maps `utils/LockService` to a stub, so reset modules and require the
 * real module after re-applying the ioredis/redlock mocks.
 */
function loadPayoutJob() {
  jest.resetModules();
  jest.mock('ioredis');
  jest.mock('redlock');
  (Redlock as unknown as jest.Mock).mockImplementation(() => ({
    lock: mockRedlockLock,
    LockError: Redlock.LockError,
  }));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../jobs/payoutJob') as typeof import('../jobs/payoutJob');
}

function makeJob(data: Partial<PayoutJobData> = {}): Job<PayoutJobData> {
  return {
    id: 'payout-job-1',
    data: {
      groupId: 'grp-1',
      amount: 50,
      recipient: 'dave@example.com',
      recipientType: 'paypal',
      currency: 'USD',
      ...data,
    },
    updateProgress: jest.fn().mockResolvedValue(undefined),
  } as unknown as Job<PayoutJobData>;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockExtend.mockImplementation(() => Promise.resolve(makeFakeLock()));
  mockRedlockLock.mockResolvedValue(makeFakeLock());
  mockPayoutTransactionFindUnique.mockResolvedValue(null);
  mockPayoutTransactionCreate.mockResolvedValue({ id: 'tx-1' });
  mockPayoutTransactionUpdate.mockResolvedValue({ id: 'tx-1', status: 'confirmed' });
  mockPayoutFailureCreate.mockResolvedValue({});
});

afterEach(() => {
  jest.useRealTimers();
});

// ── Lock acquisition / release ──────────────────────────────────────────────

describe('payoutJob – distributed lock (issue #2182)', () => {
  it('acquires the lock before payout work and releases it afterwards', async () => {
    const { processPayoutJob } = loadPayoutJob();
    const order: string[] = [];

    mockRedlockLock.mockImplementation(async () => {
      order.push('lock-acquired');
      return makeFakeLock();
    });
    mockUnlock.mockImplementation(async () => {
      order.push('lock-released');
    });
    mockPayoutTransactionCreate.mockImplementation(async () => {
      order.push('payout-work');
      return { id: 'tx-1' };
    });

    const promise = processPayoutJob(makeJob({ recipientType: 'crypto', currency: 'XLM' }));
    await jest.runAllTimersAsync();
    await promise;

    expect(mockRedlockLock).toHaveBeenCalledTimes(1);
    expect(mockRedlockLock).toHaveBeenCalledWith('lock:payout:grp-1:payout-job-1', 30000);
    expect(order).toEqual(['lock-acquired', 'payout-work', 'lock-released']);
  });

  it('releases the lock on the success path', async () => {
    const { processPayoutJob } = loadPayoutJob();

    const promise = processPayoutJob(makeJob());
    await jest.runAllTimersAsync();
    const result = await promise;

    expect(result.success).toBe(true);
    expect(mockRedlockLock).toHaveBeenCalledTimes(1);
    expect(mockUnlock).toHaveBeenCalledTimes(1);
  });

  it('releases the lock when executePayout throws', async () => {
    const { processPayoutJob } = loadPayoutJob();
    mockPayoutTransactionCreate.mockRejectedValue(new Error('db write failed'));

    const promise = processPayoutJob(makeJob({ recipientType: 'crypto', currency: 'XLM' }));
    await jest.runAllTimersAsync();

    await expect(promise).rejects.toThrow(/Failed to process payout/);
    expect(mockRedlockLock).toHaveBeenCalledTimes(1);
    expect(mockUnlock).toHaveBeenCalledTimes(1);
  });

  it('skips payout work when the lock is contended (acquisition fails)', async () => {
    const { processPayoutJob } = loadPayoutJob();
    mockRedlockLock.mockRejectedValue(new Redlock.LockError('Lock already held'));

    const promise = processPayoutJob(makeJob({ recipientType: 'crypto', currency: 'XLM' }));
    await jest.runAllTimersAsync();

    await expect(promise).rejects.toThrow(/Could not acquire lock for payout:grp-1:payout-job-1/);
    // No payout work happened and no lock was released (it was never acquired)
    expect(mockPayoutTransactionCreate).not.toHaveBeenCalled();
    expect(mockUnlock).not.toHaveBeenCalled();
  });
});
