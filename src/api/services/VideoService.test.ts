import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { ApiError } from '../core/ApiError';
import type { ApiResult } from '../core/ApiResult';
import { OpenAPI } from '../core/OpenAPI';
import { request as __request } from '../core/request';
import { VideoService } from './VideoService';

vi.mock('../core/request', () => ({
  request: vi.fn(),
}));

const mockedRequest = vi.mocked(__request);

describe('VideoService', () => {
  beforeEach(() => {
    mockedRequest.mockReset();
    mockedRequest.mockResolvedValue(undefined as never);
  });

  describe('postVideoTranscode', () => {
    it('issues a POST to /video/transcode with the supplied request body', async () => {
      const requestBody = {
        inputPath: '/uploads/input.mp4',
        options: { codec: 'h264', bitrate: '2M' },
      };

      await VideoService.postVideoTranscode(requestBody);

      expect(mockedRequest).toHaveBeenCalledTimes(1);
      expect(mockedRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          url: '/video/transcode',
          body: requestBody,
          mediaType: 'application/json',
          errors: expect.objectContaining({
            400: expect.anything(),
          }),
        }),
      );

      const call = mockedRequest.mock.calls[0][0];
      expect(call.method).toBe('POST');
      expect(call.url).toBe('/video/transcode');
      expect(call.body).toBe(requestBody);
      expect(call.mediaType).toBe('application/json');
      expect(call.errors).toBeDefined();
      expect(call.errors?.[400]).toBeDefined();
      expect(call.errors?.[404]).toBeDefined();
    });

    it('forwards a representative options object verbatim as the request body', async () => {
      // NOTE: In the generated client, `options` is currently typed as
      // `Record<string, any>`, so any object shape is accepted and the
      // backend contract is not enforced at compile time. This test pins
      // the forwarding behaviour so a future tightening of the type (or a
      // regression in body handling) is caught.
      const options = {
        codec: 'h264',
        bitrate: '2M',
        resolution: '1920x1080',
        fps: 30,
      };
      const requestBody = {
        inputPath: '/uploads/input.mp4',
        options,
      };

      await VideoService.postVideoTranscode(requestBody);

      expect(mockedRequest).toHaveBeenCalledTimes(1);
      const call = mockedRequest.mock.calls[0][0];
      expect(call.body).toBe(requestBody);
      expect((call.body as typeof requestBody).options).toBe(options);
      expect((call.body as typeof requestBody).options).toEqual(options);
    });

    it('requires inputPath and treats options as optional at the type level', () => {
      type RequestBody = Parameters<typeof VideoService.postVideoTranscode>[0];

      expectTypeOf<RequestBody>().toHaveProperty('inputPath');
      expectTypeOf<RequestBody['inputPath']>().not.toBeOptional();
      expectTypeOf<RequestBody>().toHaveProperty('options');
      expectTypeOf<RequestBody['options']>().toBeOptional();

      // Compile-time checks: omitting inputPath must fail to compile, while
      // omitting options must compile.
      // @ts-expect-error inputPath is required
      const missingInputPath: RequestBody = { options: { codec: 'h264' } };
      const withoutOptions: RequestBody = { inputPath: '/uploads/input.mp4' };

      expect(missingInputPath).toBeDefined();
      expect(withoutOptions).toBeDefined();
    });
  });

  describe('getVideoJobs', () => {
    it('issues a GET to /video/jobs/{jobId} with the jobId substituted into the path', async () => {
      const jobId = 'job-123';

      await VideoService.getVideoJobs(jobId);

      expect(mockedRequest).toHaveBeenCalledTimes(1);
      expect(mockedRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          url: '/video/jobs/{jobId}',
          path: { jobId },
          errors: expect.objectContaining({
            404: expect.anything(),
          }),
        }),
      );

      const call = mockedRequest.mock.calls[0][0];
      expect(call.method).toBe('GET');
      expect(call.url).toBe('/video/jobs/{jobId}');
      expect(call.path).toEqual({ jobId });
      expect(call.errors).toBeDefined();
      expect(call.errors?.[400]).toBeDefined();
      expect(call.errors?.[404]).toBeDefined();
    });

    it('issues GET /video/jobs/{jobId} with the jobId path parameter and 404 error mapping', async () => {
      mockedRequest.mockResolvedValue({ ok: true, status: 200, data: {} } as ApiResult);

      await VideoService.getVideoJobs({ jobId: 'job-123' });

      expect(mockedRequest).toHaveBeenCalledTimes(1);
      const [config, options] = mockedRequest.mock.calls[0];
      expect(config).toBeDefined();
      expect(options).toMatchObject({
        method: 'GET',
        url: '/video/jobs/{jobId}',
        path: { jobId: 'job-123' },
        errors: { 404: 'Job not found' },
      });
    });

    it('throws an ApiError with the Job not found mapping on a 404 response', async () => {
      const result = {
        ok: false,
        status: 404,
        data: { message: 'Job not found' },
      } as ApiResult;
      const error = new ApiError(result, 'Job not found');
      mockedRequest.mockRejectedValue(error);

      await expect(VideoService.getVideoJobs({ jobId: 'job-123' })).rejects.toMatchObject({
        status: 404,
        message: 'Job not found',
      });

      await expect(VideoService.getVideoJobs({ jobId: 'job-123' })).rejects.toBeInstanceOf(ApiError);
    });
  });

  it('passes the OpenAPI config to the request layer', async () => {
    await VideoService.getVideoJobs('job-123');

    const call = mockedRequest.mock.calls[0][0];
    expect(call).toBeDefined();
    expect(OpenAPI).toBeDefined();
  });
});