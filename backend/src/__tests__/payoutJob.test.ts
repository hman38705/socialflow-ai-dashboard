/**
 * processBatchPayoutJob – partial failure re-enqueue tests
 *
 * Verifies that failed payout items are re-enqueued individually and the
 * batch job is marked as failed when any item fails.
 */

jest.mock('../queues/queueManager', () => ({
  queueManager: {
    createQueue: jest.fn(() => ({ name: 'payout' })),
    createWorker: jest.fn(),
    addJob: jest.fn().mockResolvedValue('job-id'),
    addBulkJobs: jest.fn().mockResolvedValue(['re-job-1']),
  },
}));

jest.mock('../lib/prisma', () => ({
  prisma: { payoutFailure: { create: jest.fn().mockResolvedValue({}) } },
}));

import { Job } from 'bullmq';
import { queueManager } from '../queues/queueManager';
import { processBatchPayoutJob, deriveTransactionHash } from '../jobs/payoutJob';
import { PayoutJobData } from '../queues/payoutQueue';

const addBulkJobs = queueManager.addBulkJobs as jest.Mock;

function makeJob(payouts: PayoutJobData[]): Job<{ payouts: PayoutJobData[] }> {
  return {
    id: 'batch-1',
    data: { payouts },
    updateProgress: jest.fn().mockResolvedValue(undefined),
  } as unknown as Job<{ payouts: PayoutJobData[] }>;
}

const validPayout: PayoutJobData = {
  groupId: 'g1',
  amount: 100,
  recipient: 'alice@example.com',
  recipientType: 'paypal',
  currency: 'USD',
};

const invalidPayout: PayoutJobData = {
  groupId: '', // missing — triggers validation error
  amount: 50,
  recipient: 'bob@example.com',
  recipientType: 'bank',
  currency: 'USD',
};

beforeEach(() => addBulkJobs.mockClear());

describe('processBatchPayoutJob – partial failure', () => {
  it('re-enqueues failed items after a partial batch failure', async () => {
    await expect(processBatchPayoutJob(makeJob([validPayout, invalidPayout]))).rejects.toThrow();

    expect(addBulkJobs).toHaveBeenCalledTimes(1);
    const [queueName, jobs] = addBulkJobs.mock.calls[0];
    expect(queueName).toBe('payout');
    expect(jobs).toHaveLength(1);
    expect(jobs[0].data.recipient).toBe('bob@example.com');
  });

  it('throws so BullMQ marks the batch job as failed', async () => {
    await expect(processBatchPayoutJob(makeJob([validPayout, invalidPayout]))).rejects.toThrow(
      /failed payouts/i,
    );
  });

  it('does not re-enqueue anything when all items succeed', async () => {
    await processBatchPayoutJob(makeJob([validPayout]));
    expect(addBulkJobs).not.toHaveBeenCalled();
  });

  it('re-enqueues all items when the entire batch fails', async () => {
    await expect(
      processBatchPayoutJob(
        makeJob([invalidPayout, { ...invalidPayout, recipient: 'carol@example.com' }]),
      ),
    ).rejects.toThrow();

    const [, jobs] = addBulkJobs.mock.calls[0];
    expect(jobs).toHaveLength(2);
  });
});

// ── deriveTransactionHash tests (issue #2159) ─────────────────────────────

describe('deriveTransactionHash', () => {
  const base = {
    groupId: 'group-1',
    amount: 100,
    recipient: 'alice@example.com',
    currency: 'USD',
    jobId: 'job-1',
  };

  it('produces an identical hash for identical inputs', () => {
    expect(deriveTransactionHash({ ...base })).toBe(deriveTransactionHash({ ...base }));
  });

  it('produces a different hash when any single field changes', () => {
    const original = deriveTransactionHash({ ...base });
    const variants = [
      { ...base, groupId: 'group-2' },
      { ...base, amount: 101 },
      { ...base, recipient: 'bob@example.com' },
      { ...base, currency: 'EUR' },
      { ...base, jobId: 'job-2' },
    ];
    for (const variant of variants) {
      expect(deriveTransactionHash(variant)).not.toBe(original);
    }
  });

  it('is prefixed with stellar-tx- and is a 64-character hex digest', () => {
    const hash = deriveTransactionHash({ ...base });
    expect(hash.startsWith('stellar-tx-')).toBe(true);
    expect(hash.slice('stellar-tx-'.length)).toMatch(/^[0-9a-f]{64}$/);
  });
});

// ── Lock acquisition tests (issue #1127) ──────────────────────────────────

jest.mock('../utils/LockService', () => ({
  LockService: {
    withLock: jest.fn(async (_key: string, fn: () => Promise<unknown>) => fn()),
  },
}));

import { LockService } from '../utils/LockService';
import { processPayoutJob } from '../jobs/payoutJob';
import {
  payoutJobAttemptedTotal,
  payoutJobSucceededTotal,
  payoutJobFailedTotal,
  payoutJobDurationSeconds,
} from '../lib/metrics';

const withLock = LockService.withLock as jest.Mock;

jest.mock('../lib/prisma', () => ({
  prisma: {
    payoutFailure: { create: jest.fn().mockResolvedValue({}) },
    payoutTransaction: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
  },
}));

function makePayoutJob(data: Partial<PayoutJobData> = {}): Job<PayoutJobData> {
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

describe('processPayoutJob – row-level lock (issue #1127)', () => {
  beforeEach(() => withLock.mockClear());

  it('acquires a lock scoped to the payout group and job id', async () => {
    await processPayoutJob(makePayoutJob());

    expect(withLock).toHaveBeenCalledTimes(1);
    const [lockKey] = withLock.mock.calls[0];
    expect(lockKey).toMatch(/^payout:grp-1:/);
  });

  it('does not process the payout if the lock callback is never invoked', async () => {
    // Simulate a lock contention — withLock resolves without calling fn
    withLock.mockResolvedValueOnce(undefined);
    const { prisma } = require('../lib/prisma');

    await processPayoutJob(makePayoutJob());

    // No DB write should have happened since fn was not called
    expect(prisma.payoutTransaction.create).not.toHaveBeenCalled();
  });
});

// ── Missing required fields validation (issue #2222) ──────────────────────

describe('processPayoutJob – missing groupId validation (issue #2222)', () => {
  beforeEach(() => {
    withLock.mockClear();
    const { prisma } = require('../lib/prisma');
    prisma.payoutTransaction.create.mockClear();
  });

  it('rejects with the required-fields error when groupId is missing', async () => {
    const { prisma } = require('../lib/prisma');

    await expect(processPayoutJob(makePayoutJob({ groupId: '' }))).rejects.toThrow(
      /Missing required payout fields/,
    );

    expect(prisma.payoutTransaction.create).not.toHaveBeenCalled();
    expect(withLock).not.toHaveBeenCalled();
  });
});

describe('processPayoutJob – missing currency validation (issue #2230)', () => {
  beforeEach(() => {
    withLock.mockClear();
    jest.spyOn(payoutJobFailedTotal, 'inc').mockImplementation(() => undefined as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fails with missing-fields error and does not persist or submit a payout', async () => {
    const { prisma } = require('../lib/prisma');
    const job = makePayoutJob();
    delete (job.data as Partial<PayoutJobData>).currency;

    await expect(processPayoutJob(job)).rejects.toThrow(/Missing required payout fields/);

    expect(payoutJobFailedTotal.inc).toHaveBeenCalled();
    expect(prisma.payoutTransaction.create).not.toHaveBeenCalled();
    expect(prisma.payoutTransaction.update).not.toHaveBeenCalled();
    expect(withLock).not.toHaveBeenCalled();
  });
});

// ── Validation rejections (issue #2174) ───────────────────────────────────

describe('processPayoutJob – validation rejections (issue #2174)', () => {
  let incSpy: jest.SpyInstance;

  beforeEach(() => {
    withLock.mockClear();
    incSpy = jest
      .spyOn(payoutJobFailedTotal, 'inc')
      .mockImplementation(() => undefined as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const missingFieldCases: Array<[string, Partial<PayoutJobData>]> = [
    ['groupId', { groupId: '' }],
    ['recipient', { recipient: '' }],
    ['recipientType', { recipientType: '' }],
    ['currency', { currency: '' }],
  ];

  it.each(missingFieldCases)(
    'rejects with "Missing required payout fields" when %s is missing',
    async (_field, override) => {
      const { prisma } = require('../lib/prisma');
      prisma.payoutTransaction.create.mockClear();

      await expect(processPayoutJob(makePayoutJob(override))).rejects.toThrow(
        'Failed to process payout: Missing required payout fields',
      );

      expect(incSpy).toHaveBeenCalledTimes(1);
      expect(prisma.payoutTransaction.create).not.toHaveBeenCalled();
      expect(withLock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['zero', 0],
    ['negative', -25],
  ])(
    'rejects with "Payout amount must be greater than 0" for %s amounts',
    async (_label, amount) => {
      const { prisma } = require('../lib/prisma');
      prisma.payoutTransaction.create.mockClear();

      await expect(processPayoutJob(makePayoutJob({ amount }))).rejects.toThrow(
        'Failed to process payout: Payout amount must be greater than 0',
      );

      expect(incSpy).toHaveBeenCalledTimes(1);
      expect(prisma.payoutTransaction.create).not.toHaveBeenCalled();
      expect(withLock).not.toHaveBeenCalled();
    },
  );
});

// ── Metrics increments (issue #2206) ──────────────────────────────────────

describe('processPayoutJob – metrics increments (issue #2206)', () => {
  beforeEach(() => {
    withLock.mockClear();
    jest.spyOn(payoutJobAttemptedTotal, 'inc').mockImplementation(() => undefined as any);
    jest.spyOn(payoutJobSucceededTotal, 'inc').mockImplementation(() => undefined as any);
    jest.spyOn(payoutJobFailedTotal, 'inc').mockImplementation(() => undefined as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('increments attempted and succeeded counters once on success', async () => {
    await processPayoutJob(makePayoutJob());

    expect(payoutJobAttemptedTotal.inc).toHaveBeenCalledTimes(1);
    expect(payoutJobSucceededTotal.inc).toHaveBeenCalledTimes(1);
    expect(payoutJobFailedTotal.inc).not.toHaveBeenCalled();
  });

  it('increments attempted and failed counters once on failure', async () => {
    await expect(processPayoutJob(makePayoutJob({ groupId: '' }))).rejects.toThrow(
      /Missing required payout fields/,
    );

    expect(payoutJobAttemptedTotal.inc).toHaveBeenCalledTimes(1);
    expect(payoutJobFailedTotal.inc).toHaveBeenCalledTimes(1);
    expect(payoutJobSucceededTotal.inc).not.toHaveBeenCalled();
  });
});

// ── Duration timer tests (issue #2214) ────────────────────────────────────

describe('processPayoutJob – duration timer (issue #2214)', () => {
  const endTimer = jest.fn();

  beforeEach(() => {
    endTimer.mockClear();
    jest
      .spyOn(payoutJobDurationSeconds, 'startTimer')
      .mockReturnValue(endTimer as unknown as () => number);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('starts the timer once per payout attempt and ends it on success', async () => {
    await processPayoutJob(makePayoutJob());

    expect(payoutJobDurationSeconds.startTimer).toHaveBeenCalledTimes(1);
    expect(endTimer).toHaveBeenCalledTimes(1);
  });

  it('ends the timer when validation throws', async () => {
    await expect(processPayoutJob(makePayoutJob({ groupId: '' }))).rejects.toThrow(
      /Missing required payout fields/,
    );

    expect(payoutJobDurationSeconds.startTimer).toHaveBeenCalledTimes(1);
    expect(endTimer).toHaveBeenCalledTimes(1);
  });
});
