import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate';
import { checkPermission } from '../middleware/checkPermission';
import { createLogger } from '../lib/logger';
import { BadRequestError, ErrorCodes } from '../lib/errors';
import { getDiscoveredQueueNames, retryFailedJobs } from '../admin/jobAdminService';
import { clearCache } from '../admin/cacheAdminService';
import { listMigrations, runMigrations, rollbackMigration } from '../admin/migrationService';
import { RoleStore } from '../lib/roleStore';

const router = Router();
const logger = createLogger('admin-routes');

// ── Request Validation Schemas ────────────────────────────────────────────────

const retryJobsBodySchema = z.object({
  queueName: z.string().min(1),
  limit: z.number().int().min(1).max(1000).default(100),
  dryRun: z.boolean().default(false),
  jobId: z.string().optional(),
});

const clearCacheBodySchema = z.object({
  pattern: z.string().min(1),
  batchSize: z.number().int().min(1).max(1000).default(100),
  dryRun: z.boolean().default(false),
});

const runMigrationsBodySchema = z.object({
  name: z.string().optional(),
  dryRun: z.boolean().default(false),
  force: z.boolean().default(false),
});

function parseBody<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    throw new BadRequestError('Invalid request parameters', ErrorCodes.VALIDATION_ERROR, details);
  }
  return result.data;
}

// All admin routes require authentication and the users:manage permission
router.use(authenticate, checkPermission('users:manage'));

// ── Job Administration ────────────────────────────────────────────────────────

/**
 * @openapi
 * /admin/jobs/queues:
 *   get:
 *     tags: [Admin]
 *     summary: List discovered BullMQ queue names (admin only)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Queue names discovered in Redis
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — admin permission required
 */
router.get('/jobs/queues', async (_req, res) => {
  try {
    const queues = await getDiscoveredQueueNames();
    res.json({ queues });
  } catch (error) {
    res.status(500).json({ error: 'Failed to list queues' });
  }
});

/**
 * @openapi
 * /admin/jobs/retry:
 *   post:
 *     tags: [Admin]
 *     summary: Retry failed jobs in a BullMQ queue (admin only)
 *     description: Retries failed jobs up to the bounded numeric limit. Numeric and boolean inputs are validated against backend/src/admin/constants.ts (DEFAULT_ADMIN_LIMIT=100, MAX_ADMIN_LIMIT=1000).
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [queueName]
 *             properties:
 *               queueName:
 *                 type: string
 *                 minLength: 1
 *                 description: Name of the queue whose failed jobs should be retried.
 *               limit:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 1000
 *                 default: 100
 *                 description: Maximum number of failed jobs to retry (1 to MAX_ADMIN_LIMIT=1000, defaults to DEFAULT_ADMIN_LIMIT=100).
 *               dryRun:
 *                 type: boolean
 *                 default: false
 *                 description: When true, previews which failed jobs would be retried without re-enqueueing them. Defaults to false.
 *               jobId:
 *                 type: string
 *                 description: Optional specific failed job ID to retry.
 *     responses:
 *       200:
 *         description: Retry operation summary
 *       400:
 *         description: Validation error — missing queueName or out-of-range limit/invalid dryRun
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — admin permission required
 */
router.post('/jobs/retry', async (req, res, next) => {
  const actorId = req.user?.id;
  try {
    const { queueName, limit, dryRun, jobId } = parseBody(retryJobsBodySchema, req.body);
    const result = await retryFailedJobs({ queueName, limit, dryRun, jobId, actorId }, logger);
    res.json(result);
  } catch (error) {
    if (error instanceof BadRequestError) {
      return next(error);
    }
    res.status(500).json({ error: 'Failed to retry jobs' });
  }
});

// ── Cache Administration ──────────────────────────────────────────────────────

const CACHE_PREFIX = 'cache:';
const RESERVED_PREFIXES = ['bull:', 'lock:', 'jwt:', 'oauth:'];

/**
 * @openapi
 * /admin/cache/clear:
 *   post:
 *     tags: [Admin]
 *     summary: Clear Redis cache keys matching a pattern (admin only)
 *     description: Deletes matching cache entries in bounded batches (DEFAULT_BATCH_SIZE=100, MAX_BATCH_SIZE=1000 in backend/src/admin/constants.ts).
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [pattern]
 *             properties:
 *               pattern:
 *                 type: string
 *                 minLength: 1
 *                 description: Cache key pattern to clear (scoped under cache prefix; reserved system prefixes are rejected).
 *               batchSize:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 1000
 *                 default: 100
 *                 description: Number of Redis keys scanned and deleted per batch (1 to MAX_BATCH_SIZE=1000, defaults to DEFAULT_BATCH_SIZE=100).
 *               dryRun:
 *                 type: boolean
 *                 default: false
 *                 description: When true, counts matching keys without deleting them from Redis. Defaults to false.
 *     responses:
 *       200:
 *         description: Cache clear summary
 *       400:
 *         description: Validation error — invalid pattern, out-of-range batchSize, or invalid dryRun
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — admin permission required
 */
router.post('/cache/clear', async (req, res, next) => {
  const actorId = req.user?.id;
  try {
    const { pattern, batchSize, dryRun } = parseBody(clearCacheBodySchema, req.body);
    const scoped = pattern.startsWith(CACHE_PREFIX) ? pattern : `${CACHE_PREFIX}${pattern}`;
    const suffix = scoped.slice(CACHE_PREFIX.length);
    if (!suffix.replace(/[*?[\]^-]/g, '') || RESERVED_PREFIXES.some((p) => suffix.startsWith(p))) {
      return res.status(400).json({ error: 'pattern is too broad or targets a reserved prefix' });
    }
    const result = await clearCache({ pattern: scoped, batchSize, dryRun, actorId }, logger);
    res.json(result);
  } catch (error) {
    if (error instanceof BadRequestError) {
      return next(error);
    }
    res.status(500).json({ error: 'Failed to clear cache' });
  }
});

// ── Migration Administration ──────────────────────────────────────────────────

/**
 * @openapi
 * /admin/migrations:
 *   get:
 *     tags: [Admin]
 *     summary: List available and applied admin migrations (admin only)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Migration status list
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — admin permission required
 */
router.get('/migrations', async (_req, res) => {
  try {
    const migrations = await listMigrations();
    res.json({ migrations });
  } catch (error) {
    res.status(500).json({ error: 'Failed to list migrations' });
  }
});

/**
 * @openapi
 * /admin/migrations/run:
 *   post:
 *     tags: [Admin]
 *     summary: Execute pending admin migrations (admin only)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *                 description: Optional specific migration name to execute.
 *               dryRun:
 *                 type: boolean
 *                 default: false
 *                 description: When true, reports migrations that would run without applying changes. Defaults to false.
 *               force:
 *                 type: boolean
 *                 default: false
 *                 description: When true, bypasses the confirmation guard to execute pending migrations immediately. Defaults to false.
 *     responses:
 *       200:
 *         description: Migration execution summary
 *       400:
 *         description: Validation error — invalid dryRun/force parameter or missing force guard confirmation
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — admin permission required
 */
router.post('/migrations/run', async (req, res, next) => {
  const actorId = req.user?.id;
  try {
    const { name, dryRun, force } = parseBody(runMigrationsBodySchema, req.body);
    if (force) {
      const allowed = await RoleStore.hasPermission(actorId, 'migrations:force');
      if (!allowed) {
        return res.status(403).json({ error: 'Forbidden: force requires elevated permission' });
      }
    }
    const result = await runMigrations({ name, dryRun, force, actorId }, logger);
    if (result.forbidden) {
      return res.status(403).json({ error: 'Forbidden: force requires elevated permission' });
    }
    res.json(result);
  } catch (error) {
    if (error instanceof BadRequestError) {
      return next(error);
    }
    res.status(500).json({ error: 'Failed to run migrations' });
  }
});

/**
 * @openapi
 * /admin/migrations/{name}/rollback:
 *   post:
 *     tags: [Admin]
 *     summary: Roll back a previously applied admin migration (admin only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: name
 *         required: true
 *         schema:
 *           type: string
 *         description: Name of the migration to roll back.
 *     responses:
 *       200:
 *         description: Migration rollback result
 *       400:
 *         description: Validation error or rollback rejected
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — admin permission required
 */
router.post('/migrations/:name/rollback', async (req, res) => {
  const actorId = req.user?.id;
  try {
    const result = await rollbackMigration(req.params.name, logger, actorId);
    if (!result.success) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: 'Failed to rollback migration' });
  }
});

export default router;
