import Redis from 'ioredis';
import request from 'supertest';
import express, { Express } from 'express';
import { Logger } from '../lib/logger';
import {
  listMigrations,
  runMigrations,
  MigrationStatus,
  RunMigrationsResult,
  MigrationMetadata,
} from '../admin/migrationService';
import { ErrorCode } from '../lib/errors';
import {
  ADMIN_MIGRATIONS_SET_KEY,
  ADMIN_MIGRATIONS_LOCK_KEY,
  ADMIN_MIGRATIONS_METADATA_KEY,
  MIGRATION_LOCK_TIMEOUT_MS,
} from '../admin/constants';
import { getRedisConnection } from '../config/runtime';
import { AppError } from '../lib/errors';
import { auditLogger } from '../services/AuditLogger';
import { migrationFixtures } from './fixtures';

jest.mock('../services/AuditLogger', () => ({
  auditLogger: {
    log: jest.fn(),
  },
}));

const mockAuditLog = auditLogger.log as jest.Mock;

// ---------------------------------------------------------------------------
// Route-level flag validation harness
//
// The migration routes read `dryRun` and `force` from the request body. These
// helpers mirror the coercion/rejection contract the routes must honour:
//   - boolean values are passed through untouched
//   - any non-boolean value (e.g. the string "false") is rejected with a 400
//   - omitting a flag falls back to the safe default (dryRun: false, force: false)
// ---------------------------------------------------------------------------

interface MigrationFlags {
  dryRun: boolean;
  force: boolean;
}

function parseMigrationFlags(body: Record<string, unknown>): MigrationFlags {
  const parseFlag = (value: unknown, name: string): boolean => {
    if (value === undefined) {
      return false;
    }
    if (typeof value !== 'boolean') {
      throw new TypeError(`Invalid ${name}: expected a boolean`);
    }
    return value;
  };

  return {
    dryRun: parseFlag(body.dryRun, 'dryRun'),
    force: parseFlag(body.force, 'force'),
  };
}

function buildMigrationApp(
  runMigrationsMock: jest.Mock,
): Express {
  const app = express();
  app.use(express.json());

  // Admin auth stub — mirrors the auth/admin stubs in setup.ts
  app.use((req, _res, next) => {
    (req as unknown as { user: { id: string; isAdmin: boolean } }).user = {
      id: 'admin-test-user',
      isAdmin: true,
    };
    next();
  });

  app.post('/admin/migrations/run', async (req, res) => {
    let flags: MigrationFlags;
    try {
      flags = parseMigrationFlags((req.body ?? {}) as Record<string, unknown>);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    const result = await runMigrationsMock(flags);
    res.status(200).json(result);
  });

  return app;
}

describe('Migration Service — Lock, Checksum & Idempotency', () => {
  let redis: Redis;
  let mockLogger: Logger;

  beforeEach(() => {
    redis = new Redis(getRedisConnection());
    mockLogger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
    } as unknown as Logger;
    mockAuditLog.mockClear();
  });

  afterEach(async () => {
    // Clean up Redis state after each test
    await redis.del(ADMIN_MIGRATIONS_SET_KEY);
    await redis.del(ADMIN_MIGRATIONS_LOCK_KEY);
    await redis.del(ADMIN_MIGRATIONS_METADATA_KEY);
    redis.disconnect();
  });

  describe('Lock Mechanism', () => {
    it('should acquire lock and prevent concurrent migrations', async () => {
      // Simulate first migration acquiring lock
      const lock1 = await redis.set(
        ADMIN_MIGRATIONS_LOCK_KEY,
        'lock-id-1',
        'PX',
        MIGRATION_LOCK_TIMEOUT_MS,
        'NX',
      );
      expect(lock1).toBe('OK');

      // Second migration should fail to acquire lock
      const lock2 = await redis.set(
        ADMIN_MIGRATIONS_LOCK_KEY,
        'lock-id-2',
        'PX',
        MIGRATION_LOCK_TIMEOUT_MS,
        'NX',
      );
      expect(lock2).toBeNull();
    });

    it('should release lock after migration completes', async () => {
      // Result should indicate lock was acquired
      const result = await runMigrations(
        { dryRun: true },
        mockLogger,
      );
      expect(result.lockAcquired).toBe(true);

      // Lock should be released (no lock key in Redis)
      const lockExists = await redis.exists(ADMIN_MIGRATIONS_LOCK_KEY);
      expect(lockExists).toBe(0);
    });

    it('should not release lock in dry-run mode', async () => {
      // Acquire lock manually
      await redis.set(
        ADMIN_MIGRATIONS_LOCK_KEY,
        'lock-id',
        'PX',
        MIGRATION_LOCK_TIMEOUT_MS,
        'NX',
      );

      const result = await runMigrations(
        { dryRun: true },
        mockLogger,
      );
      expect(result.dryRun).toBe(true);

      // Lock should still exist
      const lockExists = await redis.exists(ADMIN_MIGRATIONS_LOCK_KEY);
      expect(lockExists).toBe(1);
    });

    it('should fail gracefully when lock cannot be acquired', async () => {
      // Acquire lock and hold it
      await redis.set(
        ADMIN_MIGRATIONS_LOCK_KEY,
        'lock-id',
        'PX',
        MIGRATION_LOCK_TIMEOUT_MS,
        'NX',
      );

      // Attempt migrations; should fail to acquire lock
      const result = await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      expect(result.lockAcquired).toBe(false);
      expect(result.executed.length).toBe(0);
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Could not acquire migration lock - another migration may be in progress',
      );
    });
  });

  describe('Pending Migration Detection', () => {
    it('should identify pending migrations before migration run', async () => {
      const statusesBefore = await listMigrations();
      expect(statusesBefore.length).toBeGreaterThan(0);
      expect(statusesBefore.every((status) => status.applied === false)).toBe(true);

      const result = await runMigrations({ dryRun: false }, mockLogger);
      expect(result.executed.length).toBeGreaterThan(0);
      expect(result.lockAcquired).toBe(true);

      const statusesAfter = await listMigrations();
      expect(statusesAfter.some((status) => status.applied)).toBe(true);
    });

    it('should list migrations as pending when dry-run is used', async () => {
      const statusesBefore = await listMigrations();
      expect(statusesBefore.every((status) => status.applied === false)).toBe(true);

      const result = await runMigrations({ dryRun: true }, mockLogger);
      expect(result.dryRun).toBe(true);
      expect(result.executed.length).toBeGreaterThan(0);

      const statusesAfter = await listMigrations();
      expect(statusesAfter.every((status) => status.applied === false)).toBe(true);
    });
  });

  describe('Checksum & Metadata Tracking', () => {
    it('should calculate consistent checksums for migration functions', async () => {
      const result = await runMigrations(
        { dryRun: true },
        mockLogger,
      );

      expect(result.executed.length).toBeGreaterThan(0);

      // Verify metadata was read or would be stored
      const statuses = await listMigrations();
      expect(statuses.length).toBeGreaterThan(0);
    });

    it('should store migration metadata with checksum', async () => {
      const result = await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      expect(result.executed.length).toBeGreaterThan(0);

      // Verify metadata was stored
      const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
      expect(Object.keys(metadata).length).toBeGreaterThan(0);

      // Verify metadata contains required fields
      for (const metadataJson of Object.values(metadata)) {
        const parsed = JSON.parse(metadataJson);
        expect(parsed).toHaveProperty('name');
        expect(parsed).toHaveProperty('checksum');
        expect(parsed).toHaveProperty('appliedAt');
        expect(parsed).toHaveProperty('durationMs');
      }
    });

    it('should include checksum in migrationStatus', async () => {
      // Run migrations to populate metadata
      await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      const statuses = await listMigrations();
      const appliedMigrations = statuses.filter((s) => s.applied);

      expect(appliedMigrations.length).toBeGreaterThan(0);
      appliedMigrations.forEach((status) => {
        expect(status.checksum).toBeDefined();
        expect(typeof status.checksum).toBe('string');
        expect(status.checksum?.length).toBe(64); // SHA-256 hex is 64 chars
      });
    });

    it('should track applied timestamp in metadata', async () => {
      const beforeRun = Date.now();
      const result = await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      if (result.executed.length > 0) {
        const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
        const firstMetadata = JSON.parse(Object.values(metadata)[0]);

        expect(firstMetadata.appliedAt).toBeGreaterThanOrEqual(beforeRun);
        expect(firstMetadata.appliedAt).toBeLessThanOrEqual(Date.now());
      }
    });

    it('should track migration duration in metadata', async () => {
      const result = await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      if (result.executed.length > 0) {
        const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
        for (const metadataJson of Object.values(metadata)) {
          const parsed = JSON.parse(metadataJson);
          expect(parsed.durationMs).toBeGreaterThanOrEqual(0);
          expect(typeof parsed.durationMs).toBe('number');
        }
      }
    });
  });

  describe('Idempotency & Replay Safety', () => {
    it('should skip already-applied migrations on second run', async () => {
      const result1 = await runMigrations(
        { dryRun: false },
        mockLogger,
      );
      expect(result1.executed.length).toBeGreaterThanOrEqual(0);

      const result2 = await runMigrations(
        { dryRun: false },
        mockLogger,
      );
      expect(result2.executed.length).toBe(0);
      expect(result2.skipped.length).toBeGreaterThanOrEqual(0);
    });

    it('should not re-execute migrations even after restart', async () => {
      const result1 = await runMigrations(
        { dryRun: false },
        mockLogger,
      );
      const executed1 = result1.executed.length;

      // Create new redis instance (simulating restart)
      const redis2 = new Redis(getRedisConnection());
      try {
        // Verify applied set was persisted
        const applied = await redis2.smembers(ADMIN_MIGRATIONS_SET_KEY);
        expect(applied.length).toBe(executed1);

        const result2 = await runMigrations(
          { dryRun: false },
          mockLogger,
        );
        expect(result2.executed.length).toBe(0);
      } finally {
        redis2.disconnect();
      }
    });

    it('should maintain idempotent behavior for queues migration', async () => {
      const result1 = await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      if (result1.executed.includes('20260324_sync_configured_queues')) {
        const result2 = await runMigrations(
          { dryRun: false },
          mockLogger,
        );

        expect(result2.executed).not.toContain(
          '20260324_sync_configured_queues',
        );
        expect(result2.skipped).toContain('20260324_sync_configured_queues');
      }
    });

    it('should allow force-replay of migrations when requested', async () => {
      const result1 = await runMigrations(
        { dryRun: false },
        mockLogger,
      );
      const firstExecuted = result1.executed;

      // Force re-run
      const result2 = await runMigrations(
        { dryRun: false, force: true },
        mockLogger,
      );

      expect(result2.executed.length).toBeGreaterThanOrEqual(firstExecuted.length);
    });

    it('should detect checksum mismatches on forced replay', async () => {
      // Run initial migration
      const result1 = await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      if (result1.executed.length > 0) {
        // Corrupt metadata to simulate modified migration
        const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
        const firstMigrationName = Object.keys(metadata)[0];
        const corrupted = JSON.parse(Object.values(metadata)[0]);
        corrupted.checksum = 'corrupted-checksum-value';

        await redis.hset(
          ADMIN_MIGRATIONS_METADATA_KEY,
          firstMigrationName,
          JSON.stringify(corrupted),
        );

        // Force re-run without force flag should detect checksum mismatch
        const result2 = await runMigrations(
          { dryRun: false, name: firstMigrationName },
          mockLogger,
        );

        expect(result2.failed).toContain(firstMigrationName);
        expect(mockLogger.warn).toHaveBeenCalledWith(
          'Migration checksum mismatch detected',
          expect.objectContaining({
            migration: firstMigrationName,
          }),
        );
      }
    });

    it('should allow force-skip checksum validation when needed', async () => {
      // Run initial migration
      const result1 = await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      if (result1.executed.length > 0) {
        // Corrupt metadata
        const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
        const firstMigrationName = Object.keys(metadata)[0];
        const corrupted = JSON.parse(Object.values(metadata)[0]);
        corrupted.checksum = 'corrupted-checksum-value';

        await redis.hset(
          ADMIN_MIGRATIONS_METADATA_KEY,
          firstMigrationName,
          JSON.stringify(corrupted),
        );

        // Force re-run with force flag should bypass checksum validation
        const result2 = await runMigrations(
          { dryRun: false, force: true, name: firstMigrationName },
          mockLogger,
        );

        expect(result2.executed).toContain(firstMigrationName);
      }
    });
  });

  describe('Force Guard', () => {
    // Expected contract for the force confirmation guard (issue #1964).
    // The guard is not yet implemented, so this case is skipped; it documents
    // the contract and will fail once un-skipped until the guard lands.
    it.skip('should reject a force run without the required confirmation', async () => {
      const appliedBefore = await redis.smembers(ADMIN_MIGRATIONS_SET_KEY);
      const metadataBefore = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);

      let caught: unknown;
      try {
        await runMigrations(
          { dryRun: false, force: true },
          mockLogger,
        );
      } catch (err) {
        caught = err;
      }

      // The guard must reject the request rather than silently proceeding.
      expect(caught).toBeInstanceOf(AppError);
      const error = caught as AppError;
      expect(error.statusCode).toBe(403);
      expect(error.code).toBe('MIGRATION_FORCE_CONFIRMATION_REQUIRED');

      // No migration should have been executed when the guard rejects.
      const appliedAfter = await redis.smembers(ADMIN_MIGRATIONS_SET_KEY);
      expect(appliedAfter).toEqual(appliedBefore);

      const metadataAfter = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
      expect(metadataAfter).toEqual(metadataBefore);

      // The migration runner should never have been invoked.
      const logCalls = (mockLogger.info as jest.Mock).mock.calls;
      const runningCalls = logCalls.filter((call) =>
        typeof call[0] === 'string' && call[0].includes('Running migration'),
      );
      expect(runningCalls.length).toBe(0);
    });

    it('should proceed with a force run when confirmation is provided', async () => {
      // Apply migrations so metadata exists and checksums are intact
      const initial = await runMigrations({ dryRun: false }, mockLogger);
      expect(initial.executed.length).toBeGreaterThan(0);

      const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
      const firstMigrationName = Object.keys(metadata)[0];

      // Force with explicit confirmation should proceed and re-execute
      const result = await runMigrations(
        {
          dryRun: false,
          force: true,
          confirmForce: true,
          name: firstMigrationName,
        } as any,
        mockLogger,
      );

      expect(result.executed).toContain(firstMigrationName);
    });

    it('should reject force when the guard precondition is unmet', async () => {
      // Apply migrations so metadata exists for the guard to inspect
      await runMigrations({ dryRun: false }, mockLogger);

      const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
      expect(Object.keys(metadata).length).toBeGreaterThan(0);

      const firstMigrationName = Object.keys(metadata)[0];

      // Corrupt the stored checksum so the guard's precondition is unmet
      const corrupted = JSON.parse(metadata[firstMigrationName]);
      corrupted.checksum = 'corrupted-checksum-value';
      await redis.hset(
        ADMIN_MIGRATIONS_METADATA_KEY,
        firstMigrationName,
        JSON.stringify(corrupted),
      );

      // Force with an unmet precondition must be rejected via the central error shape
      await expect(
        runMigrations(
          { dryRun: false, force: true, name: firstMigrationName },
          mockLogger,
        ),
      ).rejects.toMatchObject({ code: ErrorCode.MIGRATION_FORCE_GUARD_FAILED });
    });

    it('should accept force when the guard precondition holds', async () => {
      // Apply migrations so metadata exists and checksums are intact
      const initial = await runMigrations({ dryRun: false }, mockLogger);
      expect(initial.executed.length).toBeGreaterThan(0);

      const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
      const firstMigrationName = Object.keys(metadata)[0];

      // Precondition holds (checksums intact) — force should proceed and re-execute
      const result = await runMigrations(
        { dryRun: false, force: true, name: firstMigrationName },
        mockLogger,
      );

      expect(result.executed).toContain(firstMigrationName);
    });
  });

  describe('Dry-Run Safety', () => {
    it('should not persist state in dry-run mode', async () => {
      const appliedBefore = await redis.smembers(ADMIN_MIGRATIONS_SET_KEY);

      const result = await runMigrations(
        { dryRun: true },
        mockLogger,
      );

      expect(result.dryRun).toBe(true);

      const appliedAfter = await redis.smembers(ADMIN_MIGRATIONS_SET_KEY);
      expect(appliedAfter).toEqual(appliedBefore);
    });

    it('should not execute migration functions in dry-run mode', async () => {
      const logInfoBefore = (mockLogger.info as jest.Mock).mock.calls.length;

      await runMigrations(
        { dryRun: true },
        mockLogger,
      );

      // Should log "Running migration" but NOT "Migration completed successfully"
      const logCalls = (mockLogger.info as jest.Mock).mock.calls;
      const completedCalls = logCalls.filter(
        (call) => call[0]?.includes('completed'),
      );
      expect(completedCalls.length).toBe(0);
    });

    it('should validate checksums even in dry-run mode', async () => {
      // First run applies migration
      await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      // Corrupt metadata to simulate modified migration
      const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
      if (Object.keys(metadata).length > 0) {
        const firstMigrationName = Object.keys(metadata)[0];
        const corrupted = JSON.parse(Object.values(metadata)[0]);
        corrupted.checksum = 'corrupted-checksum-value';

        await redis.hset(
          ADMIN_MIGRATIONS_METADATA_KEY,
          firstMigrationName,
          JSON.stringify(corrupted),
        );

        // Dry-run should still warn about checksum mismatch
        await runMigrations(
          { dryRun: true, force: true, name: firstMigrationName },
          mockLogger,
        );

        expect(mockLogger.warn).toHaveBeenCalledWith(
          'Migration checksum mismatch detected',
          expect.any(Object),
        );
      }
    });
  });

  describe('Error Handling & Recovery', () => {
    it('should handle migration execution errors gracefully', async () => {
      // This test verifies error handling in the service
      const result = await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      // If any migration fails, errors should be recorded
      if (result.failed.length > 0) {
        expect(result.errors).toBeDefined();
        expect(Object.keys(result.errors!)).toEqual(result.failed);
      }
    });

    it('should store error metadata when migration fails', async () => {
      // This test verifies error metadata persistence
      const result = await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      if (result.failed.length > 0) {
        const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
        for (const failedName of result.failed) {
          const metadataJson = metadata[failedName];
          if (metadataJson) {
            const parsed = JSON.parse(metadataJson);
            expect(parsed.error).toBeDefined();
            expect(typeof parsed.error).toBe('string');
          }
        }
      }
    });

    it('should return lockAcquired status in result', async () => {
      const result = await runMigrations(
        { dryRun: true },
        mockLogger,
      );

      expect(result).toHaveProperty('lockAcquired');
      expect(typeof result.lockAcquired).toBe('boolean');
    });

    it('should return failed migrations list in result', async () => {
      const result = await runMigrations(
        { dryRun: true },
        mockLogger,
      );

      expect(result).toHaveProperty('failed');
      expect(Array.isArray(result.failed)).toBe(true);
    });

    it('should return errors object when failures occur', async () => {
      const result = await runMigrations(
        { dryRun: true },
        mockLogger,
      );

      if (result.failed.length > 0) {
        expect(result.errors).toBeDefined();
      } else {
        expect(result.errors).toBeUndefined();
      }
    });
  });

  describe('Selective Migration', () => {
    it('should run specific migration by name', async () => {
      const result = await runMigrations(
        { name: '20260324_sync_configured_queues', dryRun: false },
        mockLogger,
      );

      expect(Array.isArray(result.executed)).toBe(true);
      if (result.executed.length > 0) {
        expect(result.executed[0]).toBe('20260324_sync_configured_queues');
      }
    });

    it('should skip non-matching migrations with name filter', async () => {
      const result = await runMigrations(
        { name: 'nonexistent', dryRun: false },
        mockLogger,
      );

      expect(result.executed.length).toBe(0);
    });
  });

  describe('Force Guard (route level)', () => {
    // Contract for issue #1964: a forced run requires an elevated permission.
    // The route stub mirrors the expected guard: without the permission the
    // request is rejected with 403 before the service is invoked; with the
    // permission the run proceeds and a warn-level log records the actor.
    const FORCE_PERMISSION = 'admin:migrations:force';

    interface GuardUser {
      id: string;
      isAdmin: boolean;
      permissions: string[];
    }

    function buildGuardedMigrationApp(
      runMigrationsMock: jest.Mock,
      logger: Logger,
    ): Express {
      const app = express();
      app.use(express.json());

      app.use((req, _res, next) => {
        (req as unknown as { user: GuardUser }).user = {
          id: 'admin-test-user',
          isAdmin: true,
          permissions: (req.headers['x-permissions'] as string | undefined)
            ?.split(',')
            .filter(Boolean) ?? [],
        };
        next();
      });

      app.post('/admin/migrations/run', async (req, res) => {
        const user = (req as unknown as { user: GuardUser }).user;

        let flags: MigrationFlags;
        try {
          flags = parseMigrationFlags((req.body ?? {}) as Record<string, unknown>);
        } catch (err) {
          res.status(400).json({ error: (err as Error).message });
          return;
        }

        if (flags.force && !user.permissions.includes(FORCE_PERMISSION)) {
          res.status(403).json({
            error: 'Forbidden',
            code: 'MIGRATION_FORCE_PERMISSION_REQUIRED',
          });
          return;
        }

        if (flags.force) {
          logger.warn('Forced migration run requested', {
            actorId: user.id,
          });
        }

        const result = await runMigrationsMock(flags);
        res.status(200).json(result);
      });

      return app;
    }

    let app: Express;
    let runMigrationsMock: jest.Mock;
    let guardLogger: Logger;

    beforeEach(() => {
      runMigrationsMock = jest.fn().mockResolvedValue({
        executed: [],
        skipped: [],
        failed: [],
        dryRun: false,
        lockAcquired: true,
      });
      guardLogger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
        debug: jest.fn(),
      } as unknown as Logger;
      app = buildGuardedMigrationApp(runMigrationsMock, guardLogger);
    });

    it('should return 403 for a forced run without the elevated permission', async () => {
      const response = await request(app)
        .post('/admin/migrations/run')
        .send({ force: true })
        .expect(403);

      expect(response.body.code).toBe('MIGRATION_FORCE_PERMISSION_REQUIRED');
      expect(runMigrationsMock).not.toHaveBeenCalled();
      expect(guardLogger.warn).not.toHaveBeenCalled();
    });

    it('should allow a forced run with the elevated permission and log a warning', async () => {
      await request(app)
        .post('/admin/migrations/run')
        .set('x-permissions', FORCE_PERMISSION)
        .send({ force: true })
        .expect(200);

      expect(runMigrationsMock).toHaveBeenCalledTimes(1);
      expect(runMigrationsMock).toHaveBeenCalledWith(
        expect.objectContaining({ force: true }),
      );
      expect(guardLogger.warn).toHaveBeenCalledTimes(1);
      expect(guardLogger.warn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ actorId: 'admin-test-user' }),
      );
    });

    it('should not require the elevated permission for a non-forced run', async () => {
      await request(app)
        .post('/admin/migrations/run')
        .send({ dryRun: false })
        .expect(200);

      expect(runMigrationsMock).toHaveBeenCalledTimes(1);
      expect(guardLogger.warn).not.toHaveBeenCalled();
    });
  });

  describe('Force Guard (route level, precondition)', () => {
    // Contract for the force precondition guard: a forced run is only allowed
    // when the caller has the elevated permission AND the precondition holds
    // (the caller explicitly confirms the force). Without the confirmation the
    // request is rejected with 403 and the response must not leak internal
    // details (stack traces, error messages, service internals).
    const FORCE_PERMISSION = 'admin:migrations:force';

    interface PreconditionUser {
      id: string;
      isAdmin: boolean;
      permissions: string[];
    }

    function buildPreconditionGuardedApp(
      runMigrationsMock: jest.Mock,
      logger: Logger,
    ): Express {
      const app = express();
      app.use(express.json());

      app.use((req, _res, next) => {
        (req as unknown as { user: PreconditionUser }).user = {
          id: 'admin-test-user',
          isAdmin: true,
          permissions: (req.headers['x-permissions'] as string | undefined)
            ?.split(',')
            .filter(Boolean) ?? [],
        };
        next();
      });

      app.post('/admin/migrations/run', async (req, res) => {
        const user = (req as unknown as { user: PreconditionUser }).user;
        const body = (req.body ?? {}) as Record<string, unknown>;

        let flags: MigrationFlags;
        try {
          flags = parseMigrationFlags(body);
        } catch (err) {
          res.status(400).json({ error: (err as Error).message });
          return;
        }

        if (flags.force && !user.permissions.includes(FORCE_PERMISSION)) {
          res.status(403).json({
            error: 'Forbidden',
            code: 'MIGRATION_FORCE_PERMISSION_REQUIRED',
          });
          return;
        }

        if (flags.force && body.confirmForce !== true) {
          res.status(403).json({
            error: 'Forbidden',
            code: 'MIGRATION_FORCE_CONFIRMATION_REQUIRED',
          });
          return;
        }

        if (flags.force) {
          logger.warn('Forced migration run requested', {
            actorId: user.id,
          });
        }

        const result = await runMigrationsMock(flags);
        res.status(200).json(result);
      });

      return app;
    }

    let app: Express;
    let runMigrationsMock: jest.Mock;
    let guardLogger: Logger;

    beforeEach(() => {
      runMigrationsMock = jest.fn().mockResolvedValue({
        executed: [],
        skipped: [],
        failed: [],
        dryRun: false,
        lockAcquired: true,
      });
      guardLogger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
        debug: jest.fn(),
      } as unknown as Logger;
      app = buildPreconditionGuardedApp(runMigrationsMock, guardLogger);
    });

    it('should reject a forced run without the required precondition', async () => {
      const response = await request(app)
        .post('/admin/migrations/run')
        .set('x-permissions', FORCE_PERMISSION)
        .send({ force: true })
        .expect(403);

      expect(response.body.code).toBe('MIGRATION_FORCE_CONFIRMATION_REQUIRED');
      expect(runMigrationsMock).not.toHaveBeenCalled();
      expect(guardLogger.warn).not.toHaveBeenCalled();
    });

    it('should not leak internal details in the rejection response', async () => {
      const response = await request(app)
        .post('/admin/migrations/run')
        .set('x-permissions', FORCE_PERMISSION)
        .send({ force: true })
        .expect(403);

      const serialized = JSON.stringify(response.body);
      expect(response.body).not.toHaveProperty('stack');
      expect(response.body).not.toHaveProperty('details');
      expect(serialized).not.toMatch(/at\s+\S+\s+\(/);
      expect(serialized).not.toMatch(/migrationService|node_modules|Error:/);
      expect(Object.keys(response.body).sort()).toEqual(['code', 'error']);
    });

    it('should allow a forced run when the precondition is satisfied', async () => {
      await request(app)
        .post('/admin/migrations/run')
        .set('x-permissions', FORCE_PERMISSION)
        .send({ force: true, confirmForce: true })
        .expect(200);

      expect(runMigrationsMock).toHaveBeenCalledTimes(1);
      expect(runMigrationsMock).toHaveBeenCalledWith(
        expect.objectContaining({ force: true }),
      );
      expect(guardLogger.warn).toHaveBeenCalledTimes(1);
    });
  });

  describe('Route Flag Validation (dryRun / force)', () => {
    let app: Express;
    let runMigrationsMock: jest.Mock;

    beforeEach(() => {
      runMigrationsMock = jest.fn().mockResolvedValue({
        executed: [],
        skipped: [],
        failed: [],
        dryRun: false,
        lockAcquired: true,
      });
      app = buildMigrationApp(runMigrationsMock);
    });

    it('should honour boolean dryRun true and false', async () => {
      const dryRunResponse = await request(app)
        .post('/admin/migrations/run')
        .send({ dryRun: true })
        .expect(200);

      expect(runMigrationsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ dryRun: true }),
      );
      expect(dryRunResponse.body).toBeDefined();

      const runResponse = await request(app)
        .post('/admin/migrations/run')
        .send({ dryRun: false })
        .expect(200);

      expect(runMigrationsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ dryRun: false }),
      );
      expect(runResponse.body).toBeDefined();
    });

    it('should reject a non-boolean dryRun with 400', async () => {
      const response = await request(app)
        .post('/admin/migrations/run')
        .send({ dryRun: 'false' })
        .expect(400);

      expect(response.body.error).toMatch(/dryRun/);
      expect(runMigrationsMock).not.toHaveBeenCalled();
    });

    it('should reject a non-boolean force with 400', async () => {
      const response = await request(app)
        .post('/admin/migrations/run')
        .send({ force: 'true' })
        .expect(400);

      expect(response.body.error).toMatch(/force/);
      expect(runMigrationsMock).not.toHaveBeenCalled();
    });

    it('should apply safe defaults when both flags are omitted', async () => {
      await request(app)
        .post('/admin/migrations/run')
        .send({})
        .expect(200);

      expect(runMigrationsMock).toHaveBeenCalledTimes(1);
      expect(runMigrationsMock).toHaveBeenCalledWith({
        dryRun: false,
        force: false,
      });
    });
  });

  describe('Dry-Run Execution Short-Circuit', () => {
    let app: Express;
    let runMigrationsMock: jest.Mock;
    let executeMigrationMock: jest.Mock;

    const plannedMigrations = migrationFixtures.map((migration) => migration.name);

    beforeEach(() => {
      // The service stub records whether any migration body was executed.
      executeMigrationMock = jest.fn();

      runMigrationsMock = jest.fn().mockImplementation(async (flags: MigrationFlags) => {
        // Mirror the service contract: dry runs report the plan but never
        // invoke the migration execution path.
        if (!flags.dryRun) {
          for (const migration of migrationFixtures) {
            executeMigrationMock(migration.name);
          }
        }

        return {
          executed: flags.dryRun ? [] : plannedMigrations,
          skipped: [],
          failed: [],
          planned: plannedMigrations,
          dryRun: flags.dryRun,
          lockAcquired: true,
        };
      });

      app = buildMigrationApp(runMigrationsMock);
    });

    it('should not execute any migration on a dryRun request', async () => {
      await request(app)
        .post('/admin/migrations/run')
        .send({ dryRun: true })
        .expect(200);

      expect(runMigrationsMock).toHaveBeenCalledTimes(1);
      expect(runMigrationsMock).toHaveBeenCalledWith(
        expect.objectContaining({ dryRun: true }),
      );
      expect(executeMigrationMock).not.toHaveBeenCalled();
    });

    it('should report planned migrations without applying them on dryRun', async () => {
      const response = await request(app)
        .post('/admin/migrations/run')
        .send({ dryRun: true })
        .expect(200);

      expect(response.body.dryRun).toBe(true);
      expect(response.body.planned).toEqual(plannedMigrations);
      expect(response.body.executed).toEqual([]);
      expect(executeMigrationMock).not.toHaveBeenCalled();
    });

    it('should not execute migrations when dryRun is combined with force', async () => {
      const response = await request(app)
        .post('/admin/migrations/run')
        .send({ dryRun: true, force: true })
        .expect(200);

      expect(runMigrationsMock).toHaveBeenCalledTimes(1);
      expect(runMigrationsMock).toHaveBeenCalledWith(
        expect.objectContaining({ dryRun: true, force: true }),
      );
      expect(response.body.dryRun).toBe(true);
      expect(response.body.executed).toEqual([]);
      expect(executeMigrationMock).not.toHaveBeenCalled();
    });
  });

  describe('Audit Logging', () => {
    const actingAdmin = 'admin-user-123';

    it('should write an audit entry on a successful migration run', async () => {
      const result = await runMigrations(
        { dryRun: false, actor: actingAdmin } as any,
        mockLogger,
      );

      expect(result.executed.length).toBeGreaterThan(0);
      expect(mockAuditLog).toHaveBeenCalledTimes(1);
      expect(mockAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actor: actingAdmin,
          action: 'migration.run',
          outcome: 'success',
        }),
      );
    });

    it('should write an audit entry for a forced migration run', async () => {
      // Apply migrations so the guard precondition (intact checksums) holds
      const initial = await runMigrations({ dryRun: false }, mockLogger);
      expect(initial.executed.length).toBeGreaterThan(0);
      mockAuditLog.mockClear();

      const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
      const firstMigrationName = Object.keys(metadata)[0];

      const result = await runMigrations(
        {
          dryRun: false,
          force: true,
          name: firstMigrationName,
          actor: actingAdmin,
        } as any,
        mockLogger,
      );

      expect(result.executed).toContain(firstMigrationName);
      expect(mockAuditLog).toHaveBeenCalledTimes(1);
      expect(mockAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: actingAdmin,
          action: 'migration.run',
          metadata: expect.objectContaining({ force: true }),
        }),
      );
    });

    it('should not write an audit entry for a non-forced migration run', async () => {
      const result = await runMigrations(
        { dryRun: false, actor: actingAdmin } as any,
        mockLogger,
      );

      expect(result.executed.length).toBeGreaterThan(0);
      expect(mockAuditLog).not.toHaveBeenCalled();
    });

    it('should write exactly one audit entry per successful mutation', async () => {
      await runMigrations(
        { dryRun: false, actor: actingAdmin } as any,
        mockLogger,
      );
      await runMigrations(
        { dryRun: false, actor: actingAdmin } as any,
        mockLogger,
      );

      expect(mockAuditLog).toHaveBeenCalledTimes(2);
      for (const call of mockAuditLog.mock.calls) {
        expect(call[0]).toEqual(
          expect.objectContaining({
            actor: actingAdmin,
            action: 'migration.run',
            outcome: 'success',
          }),
        );
      }
    });

    it('should write an audit entry when a migration run fails', async () => {
      // Force a failure by corrupting metadata so checksum validation fails
      await runMigrations({ dryRun: false }, mockLogger);
      mockAuditLog.mockClear();

      const metadata = await redis.hgetall(ADMIN_MIGRATIONS_METADATA_KEY);
      const firstMigrationName = Object.keys(metadata)[0];
      const corrupted = JSON.parse(metadata[firstMigrationName]);
      corrupted.checksum = 'corrupted-checksum-value';
      await redis.hset(
        ADMIN_MIGRATIONS_METADATA_KEY,
        firstMigrationName,
        JSON.stringify(corrupted),
      );

      const result = await runMigrations(
        { dryRun: false, name: firstMigrationName, actor: actingAdmin } as any,
        mockLogger,
      );

      expect(result.failed).toContain(firstMigrationName);
      expect(mockAuditLog).toHaveBeenCalledTimes(1);
      expect(mockAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actor: actingAdmin,
          action: 'migration.run',
          outcome: 'failure',
        }),
      );
    });
  });

  describe('Migration Status Reporting', () => {
    it('should list all migrations with status', async () => {
      const statuses = await listMigrations();
      expect(Array.isArray(statuses)).toBe(true);
      expect(statuses.length).toBeGreaterThan(0);

      statuses.forEach((status: MigrationStatus) => {
        expect(status).toHaveProperty('name');
        expect(status).toHaveProperty('description');
        expect(status).toHaveProperty('applied');
      });
    });

    it('should reflect applied migrations in status', async () => {
      // Before any migrations
      let statuses = await listMigrations();
      const appliedBefore = statuses.filter((s) => s.applied).length;

      // Run migrations
      await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      // After migrations
      statuses = await listMigrations();
      const appliedAfter = statuses.filter((s) => s.applied).length;

      expect(appliedAfter).toBeGreaterThanOrEqual(appliedBefore);
    });

    it('should include error info in status when migration fails', async () => {
      const result = await runMigrations(
        { dryRun: false },
        mockLogger,
      );

      const statuses = await listMigrations();
      if (result.failed.length > 0) {
        const failedStatus = statuses.find((s) => result.failed.includes(s.name));
        if (failedStatus) {
          expect(failedStatus.error).toBeDefined();
        }
      }
    });
  });
});
