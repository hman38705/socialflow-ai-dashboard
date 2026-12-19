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
import { processBatchPayoutJob } from '../jobs/payoutJob';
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

// ── Lock acquisition tests (issue #1127) ──────────────────────────────────

jest.mock('../utils/LockService', () => ({
  LockService: {
    withLock: jest.fn(async (_key: string, fn: () => Promise<unknown>) => fn()),
  },
}));

import { LockService } from '../utils/LockService';
import { processPayoutJob } from '../jobs/payoutJob';
import { payoutJobFailedTotal } from '../lib/metrics';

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
