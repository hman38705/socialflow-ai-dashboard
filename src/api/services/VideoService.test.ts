import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ApiError } from '../core/ApiError';
import type { ApiResult } from '../core/ApiResult';
import * as requestModule from '../core/request';
import { VideoService } from './VideoService';

describe('VideoService.postVideoTranscode', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws an ApiError with the Validation error mapping on a 400 response', async () => {
    const result: ApiResult = {
      url: '/video/transcode',
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      body: {},
    };

    const requestSpy = vi
      .spyOn(requestModule, '__request')
      .mockRejectedValue(new ApiError(result, 'Validation error', result.body));

    await expect(
      VideoService.postVideoTranscode({
        requestBody: {
          inputPath: '/videos/input.mp4',
          options: { codec: 'h264' },
        },
      }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      message: 'Validation error',
    });

    expect(requestSpy).toHaveBeenCalledTimes(1);
  });

  it('issues POST /video/transcode with the supplied body and 400 error mapping', async () => {
    const result: ApiResult = {
      url: '/video/transcode',
      ok: true,
      status: 200,
      statusText: 'OK',
      body: {},
    };

    const requestSpy = vi
      .spyOn(requestModule, '__request')
      .mockResolvedValue(result);

    const inputPath = '/videos/input.mp4';
    const options = { codec: 'h264' };

    await VideoService.postVideoTranscode({
      requestBody: { inputPath, options },
    });

    expect(requestSpy).toHaveBeenCalledTimes(1);
    const callArg = requestSpy.mock.calls[0][0];

    expect(callArg.method).toBe('POST');
    expect(callArg.url).toBe('/video/transcode');
    expect(callArg.mediaType).toBe('application/json');
    expect(callArg.body).toEqual({ inputPath, options });
    expect(callArg.errors).toMatchObject({ 400: 'Validation error' });
  });
});