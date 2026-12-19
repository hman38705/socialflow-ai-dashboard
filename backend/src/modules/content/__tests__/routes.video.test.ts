import express from 'express';
import request from 'supertest';

// Never touch the filesystem: the real storage engine writes to uploads/videos.
jest.mock('../../../lib/uploadStorage', () => ({
  createUploadStorage: jest.fn(() => ({
    _handleFile: (_req: unknown, _file: unknown, cb: (err: null, info: object) => void) =>
      cb(null, { path: '/tmp/mocked-video.mp4', size: 0 }),
    _removeFile: (_req: unknown, _file: unknown, cb: (err: null) => void) => cb(null),
  })),
}));

jest.mock('../services/VideoService', () => ({
  videoService: {
    uploadVideo: jest.fn(),
  },
}));

jest.mock('../services/VideoQueue', () => ({
  videoQueue: {
    enqueue: jest.fn(),
  },
}));

jest.mock('../services/VideoHealthService', () => ({
  videoHealthService: {
    checkHealth: jest.fn(),
    getHealthStatus: jest.fn(),
  },
}));

import { videoService } from '../services/VideoService';
import { videoQueue } from '../services/VideoQueue';
import { videoHealthService } from '../services/VideoHealthService';
import videoRouter, {
  VIDEO_UPLOAD_MAX_BYTES,
  videoUploadOptions,
} from '../routes.video';

const mockedVideoService = videoService as jest.Mocked<typeof videoService>;
const mockedVideoQueue = videoQueue as jest.Mocked<typeof videoQueue>;
const mockedVideoHealthService = videoHealthService as jest.Mocked<typeof videoHealthService>;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/video', videoRouter);
  return app;
}

describe('content/routes.video', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('POST /video/upload', () => {
    it('uploads a valid video and enqueues processing', async () => {
      mockedVideoService.uploadVideo.mockResolvedValue({
        id: 'video-1',
        url: 'https://cdn.example.com/video-1.mp4',
      } as never);
      mockedVideoQueue.enqueue.mockResolvedValue({ jobId: 'job-1' } as never);

      const res = await request(buildApp())
        .post('/video/upload')
        .attach('video', Buffer.from('fake-video-bytes'), {
          filename: 'clip.mp4',
          contentType: 'video/mp4',
        });

      expect(res.status).toBeLessThan(400);
      expect(mockedVideoService.uploadVideo).toHaveBeenCalledTimes(1);
      expect(mockedVideoQueue.enqueue).toHaveBeenCalledTimes(1);
    });

    it('rejects an upload with no file attached', async () => {
      const res = await request(buildApp()).post('/video/upload');

      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(mockedVideoService.uploadVideo).not.toHaveBeenCalled();
      expect(mockedVideoQueue.enqueue).not.toHaveBeenCalled();
    });

    it('rejects an invalid (non-video) file type', async () => {
      const res = await request(buildApp())
        .post('/video/upload')
        .attach('video', Buffer.from('not-a-video'), {
          filename: 'notes.txt',
          contentType: 'text/plain',
        });

      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(mockedVideoService.uploadVideo).not.toHaveBeenCalled();
      expect(mockedVideoQueue.enqueue).not.toHaveBeenCalled();
    });
  });

  describe('upload limits', () => {
    it('caps video uploads at 500 MB', () => {
      expect(videoUploadOptions.limits?.fileSize).toBe(500 * 1024 * 1024);
      expect(VIDEO_UPLOAD_MAX_BYTES).toBe(500 * 1024 * 1024);
    });

    it('rejects a non-video MIME type in the fileFilter', () => {
      const cb = jest.fn();
      videoUploadOptions.fileFilter!(
        {} as never,
        { mimetype: 'application/pdf' } as never,
        cb as never,
      );

      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb.mock.calls[0][0]).toBeInstanceOf(Error);
      expect(cb.mock.calls[0][0].message).toMatch(/Invalid file type/);
    });

    it('accepts a video MIME type in the fileFilter', () => {
      const cb = jest.fn();
      videoUploadOptions.fileFilter!(
        {} as never,
        { mimetype: 'video/mp4' } as never,
        cb as never,
      );

      expect(cb).toHaveBeenCalledWith(null, true);
    });
  });

  describe('GET /video/health', () => {
    it('returns 200 when the video service is healthy', async () => {
      mockedVideoHealthService.getHealthStatus.mockResolvedValue({
        status: 'healthy',
      } as never);

      const res = await request(buildApp()).get('/video/health');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'healthy' });
      expect(mockedVideoHealthService.getHealthStatus).toHaveBeenCalledTimes(1);
    });

    it('returns 503 when the video service is unhealthy', async () => {
      mockedVideoHealthService.getHealthStatus.mockResolvedValue({
        status: 'unhealthy',
      } as never);

      const res = await request(buildApp()).get('/video/health');

      expect(res.status).toBe(503);
      expect(res.body).toEqual({ status: 'unhealthy' });
      expect(mockedVideoHealthService.getHealthStatus).toHaveBeenCalledTimes(1);
    });

    it('returns 500 with an error body when getHealthStatus throws', async () => {
      mockedVideoHealthService.getHealthStatus.mockRejectedValue(
        new Error('ffmpeg check failed')
      );

      const res = await request(buildApp()).get('/video/health');

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        status: 'unhealthy',
        error: 'Failed to check health status',
      });
      expect(mockedVideoHealthService.getHealthStatus).toHaveBeenCalledTimes(1);
    });
  });
});
