import { beforeEach, describe, expect, it, vi } from 'vitest';

const { __request } = vi.hoisted(() => ({
  __request: vi.fn(),
}));

vi.mock('../core/request', () => ({
  request: __request,
}));

import { CancelablePromise } from '../core/CancelablePromise';
import type { VideoJob } from '../models/VideoJob';
import { VideoService } from './VideoService';

const videoJobFixture: VideoJob = {
  jobId: 'job-123',
  status: 'pending',
  inputPath: '/videos/input.mp4',
  outputPath: '/videos/output.mp4',
  createdAt: '2024-01-01T00:00:00Z',
  updatedAt: '2024-01-01T00:00:00Z',
};

describe('VideoService', () => {
  beforeEach(() => {
    __request.mockReset();
  });

  describe('postVideoTranscode', () => {
    it('returns a cancelable promise and sends the expected request', async () => {
      __request.mockImplementation(
        () =>
          new CancelablePromise<VideoJob>((resolve) => {
            resolve(videoJobFixture);
          }),
      );

      const requestBody = {
        inputPath: '/videos/input.mp4',
        options: { codec: 'h264', bitrate: '5000k' },
      };

      const promise = VideoService.postVideoTranscode({ requestBody });

      expect(promise).toBeInstanceOf(CancelablePromise);
      expect(typeof promise.cancel).toBe('function');

      await expect(promise).resolves.toEqual(videoJobFixture);

      expect(__request).toHaveBeenCalledTimes(1);
      expect(__request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          url: '/video/transcode',
          body: requestBody,
          mediaType: 'application/json',
          errors: { 400: 'Validation error' },
        }),
      );
    });

    it('can be cancelled', () => {
      __request.mockImplementation(
        () =>
          new CancelablePromise<VideoJob>(() => {
            // never resolves
          }),
      );

      const promise = VideoService.postVideoTranscode({
        requestBody: {
          inputPath: '/videos/input.mp4',
          options: { codec: 'h264' },
        },
      });

      expect(promise.isCancelled).toBe(false);
      promise.cancel();
      expect(promise.isCancelled).toBe(true);
    });
  });

  describe('getVideoJobs', () => {
    it('returns a cancelable promise and interpolates the path parameter', async () => {
      __request.mockImplementation(
        () =>
          new CancelablePromise<VideoJob>((resolve) => {
            resolve(videoJobFixture);
          }),
      );

      const promise = VideoService.getVideoJobs({ jobId: 'job-123' });

      expect(promise).toBeInstanceOf(CancelablePromise);
      expect(typeof promise.cancel).toBe('function');

      await expect(promise).resolves.toEqual(videoJobFixture);

      expect(__request).toHaveBeenCalledTimes(1);
      expect(__request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          url: '/video/jobs/{jobId}',
          path: { jobId: 'job-123' },
          errors: { 404: 'Job not found' },
        }),
      );
    });

    it('can be cancelled', () => {
      __request.mockImplementation(
        () =>
          new CancelablePromise<VideoJob>(() => {
            // never resolves
          }),
      );

      const promise = VideoService.getVideoJobs({ jobId: 'job-123' });

      expect(promise.isCancelled).toBe(false);
      promise.cancel();
      expect(promise.isCancelled).toBe(true);
    });
  });
});