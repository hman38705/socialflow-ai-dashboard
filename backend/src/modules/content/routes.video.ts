import { Router, Request, Response } from 'express';
import multer from 'multer';
import { createUploadStorage } from '../../lib/uploadStorage';
import { videoService } from '../../../services/VideoService';
import { videoQueue } from '../../../queues/VideoQueue';
import { videoHealthService } from '../../../services/VideoHealthService';
import { authMiddleware, AuthRequest } from '../../auth/middleware/authMiddleware';

const router = Router();

/**
 * jobId -> owning userId; jobs are only visible to the user who created them.
 *
 * The map is bounded to MAX_JOB_OWNERS entries to keep memory flat under
 * repeated uploads. Insertion order is used for eviction: once the cap is
 * reached the oldest entry is dropped first (FIFO). Entries are also removed
 * as soon as a job reaches a terminal state (completed/failed) or is deleted,
 * so evicted or finished jobs are no longer reported as owned by `ownsJob`.
 */
const MAX_JOB_OWNERS = 1000;
const jobOwners = new Map<string, string>();

const recordJobOwner = (jobId: string, userId: string) => {
  // Re-inserting refreshes the entry's position so it is evicted last.
  jobOwners.delete(jobId);
  jobOwners.set(jobId, userId);
  while (jobOwners.size > MAX_JOB_OWNERS) {
    const oldest = jobOwners.keys().next().value;
    if (oldest === undefined) break;
    jobOwners.delete(oldest);
  }
};

const forgetJobOwner = (jobId: string) => {
  jobOwners.delete(jobId);
};

const ownsJob = (jobId: string, userId: string | undefined) =>
  !!userId && jobOwners.get(jobId) === userId;

const TERMINAL_JOB_STATUSES = new Set(['completed', 'failed', 'cancelled']);

/**
 * @openapi
 * /video/health:
 *   get:
 *     tags: [Video]
 *     summary: Check video service health (FFmpeg availability)
 *     security: []
 *     responses:
 *       200:
 *         description: Service is healthy
 *       503:
 *         description: Service is unhealthy
 */
router.get('/health', async (req: Request, res: Response) => {
  try {
    const health = await videoHealthService.getHealthStatus();
    const statusCode = health.status === 'healthy' ? 200 : 503;
    res.status(statusCode).json(health);
  } catch (_error) {
    res.status(500).json({
      status: 'unhealthy',
      error: 'Failed to check health status',
    });
  }
});

router.use(authMiddleware);

// Configure multer for video uploads
export const VIDEO_UPLOAD_MAX_BYTES = 500 * 1024 * 1024; // 500MB max
export const MAX_VIDEO_UPLOAD_BYTES = VIDEO_UPLOAD_MAX_BYTES;

export const VIDEO_UPLOAD_ALLOWED_MIMES = [
  'video/mp4',
  'video/mpeg',
  'video/quicktime',
  'video/x-msvideo',
  'video/webm',
];
export const ALLOWED_VIDEO_MIMES: string[] = VIDEO_UPLOAD_ALLOWED_MIMES;

const storage = createUploadStorage('videos');

export const videoUploadOptions: multer.Options = {
  storage,
  limits: {
    fileSize: VIDEO_UPLOAD_MAX_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    if (VIDEO_UPLOAD_ALLOWED_MIMES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only video files are allowed.'));
    }
  },
};

export const upload = multer(videoUploadOptions);

/**
 * @openapi
 * /video/upload:
 *   post:
 *     tags: [Video]
 *     summary: Upload a video and start transcoding
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [video]
 *             properties:
 *               video:
 *                 type: string
 *                 format: binary
 *                 description: Video file (mp4, mpeg, mov, avi, webm — max 500 MB)
 *               options:
 *                 type: string
 *                 description: JSON-encoded transcoding options
 *     responses:
 *       202:
 *         description: Transcoding job queued
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 jobId: { type: string }
 *                 status: { type: string }
 *       400:
 *         description: No video file provided
 *       500:
 *         description: Upload failed
 */
router.post('/upload', upload.single('video'), async (req: AuthRequest, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No video file provided' });
    }

    const inputPath = req.file.path;
    const options = req.body.options ? JSON.parse(req.body.options) : {};

    // Create transcoding job
    const jobId = await videoService.createTranscodingJob(inputPath, options, req.user!.id);
    recordJobOwner(jobId, req.user!.id);

    res.status(202).json({
      message: 'Video uploaded successfully. Transcoding started.',
      jobId,
      status: 'pending',
    });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Failed to upload video' });
  }
});

/**
 * @openapi
 * /video/job/{jobId}:
 *   get:
 *     tags: [Video]
 *     summary: Get transcoding job status
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Job details
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/VideoJob'
 *       404:
 *         description: Job not found
 *   delete:
 *     tags: [Video]
 *     summary: Cancel a transcoding job
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Job cancelled
 *       404:
 *         description: Job not found
 */
router.get('/job/:jobId', async (req: AuthRequest, res: Response) => {
  const { jobId } = req.params;
  const job = ownsJob(jobId, req.user?.id) ? await videoService.getJob(jobId) : undefined;

  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  if (TERMINAL_JOB_STATUSES.has(job.status)) {
    forgetJobOwner(jobId);
  }

  res.json(job);
});

/**
 * @openapi
 * /video/jobs:
 *   get:
 *     tags: [Video]
 *     summary: List the caller's transcoding jobs
 *     responses:
 *       200:
 *         description: Array of jobs
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 jobs:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/VideoJob'
 */
router.get('/jobs', async (req: AuthRequest, res: Response) => {
  const jobs = (await videoService.getAllJobs()).filter((j) => {
    if (!ownsJob(j.id, req.user?.id)) return false;
    if (TERMINAL_JOB_STATUSES.has(j.status)) {
      forgetJobOwner(j.id);
    }
    return true;
  });
  res.json({ jobs });
});

/**
 * DELETE /api/video/job/:jobId
 * Cancel a transcoding job
 */
router.delete('/job/:jobId', async (req: AuthRequest, res: Response) => {
  const { jobId } = req.params;
  const cancelled = ownsJob(jobId, req.user?.id) && (await videoService.cancelJob(jobId));

  if (!cancelled) {
    return res.status(404).json({ error: 'Job not found' });
  }

  forgetJobOwner(jobId);
  res.json({ message: 'Job cancelled successfully' });
});

/**
 * @openapi
 * /video/queue/status:
 *   get:
 *     tags: [Video]
 *     summary: Get cluster-wide video transcode queue status
 *     responses:
 *       200:
 *         description: Queue status
 */
router.get('/queue/status', async (req: Request, res: Response) => {
  try {
    const status = await videoQueue.getStatus();
    res.json(status);
  } catch (_error) {
    res.status(500).json({ error: 'Failed to get queue status' });
  }
});

export { MAX_JOB_OWNERS, jobOwners, ownsJob, recordJobOwner, forgetJobOwner };
export const videoRouter = router;
export default router;
