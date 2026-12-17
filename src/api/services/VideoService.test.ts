import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiError } from '../core/ApiError';
import type { ApiResult } from '../core/ApiResult';

vi.mock('../core/request', () => ({
  __request: vi.fn(),
}));

import { __request } from '../core/request';
import { VideoService } from './VideoService';

const mockedRequest = vi.mocked(__request);

describe('VideoService.getVideoJobs', () => {
  beforeEach(() => {
    mockedRequest.mockReset();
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