import express from 'express';
import request from 'supertest';

jest.mock('../middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    const userId = req.headers['x-test-user'];
    if (userId) {
      req.user = { id: userId };
    }
    next();
  },
}));

jest.mock('../services/VideoService', () => ({
  videoService: {
    createTranscodingJob: jest.fn().mockResolvedValue('job-1'),
  },
}));

jest.mock('../queues/VideoQueue', () => ({
  videoQueue: {
    add: jest.fn().mockResolvedValue({ id: 'job-1' }),
  },
}));

jest.mock('../services/VideoHealthService', () => ({
  videoHealthService: {
    getHealth: jest.fn().mockResolvedValue({ status: 'ok' }),
  },
}));

import { videoRouter } from '../modules/content/routes.video';
import { videoService } from '../services/VideoService';
import { videoQueue } from '../queues/VideoQueue';

const app = express();
app.use(express.json());
app.use('/video', videoRouter);

describe('POST /video/upload options field', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (videoService.createTranscodingJob as jest.Mock).mockResolvedValue('job-1');
  });

  it('forwards valid JSON options to the transcoding job', async () => {
    const options = {
      qualities: [{ name: '720p', width: 1280, height: 720, bitrate: '2500k' }],
    };

    const res = await request(app)
      .post('/video/upload')
      .set('x-test-user', 'user-1')
      .attach('video', Buffer.from('fake video content'), {
        filename: 'a.mp4',
        contentType: 'video/mp4',
      })
      .field('options', JSON.stringify(options));

    expect(res.status).toBe(202);
    expect(videoService.createTranscodingJob).toHaveBeenCalledTimes(1);

    const callArgs = (videoService.createTranscodingJob as jest.Mock).mock.calls[0];
    expect(callArgs[0]).toEqual(expect.any(String));
    expect(callArgs[0]).toMatch(/a\.mp4$/);
    expect(callArgs[1]).toEqual(options);
    expect(callArgs[2]).toBe('user-1');
  });

  it('returns 400 reporting the missing file when no video is attached', async () => {
    const res = await request(app).post('/video/upload').set('x-test-user', 'user-1');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/no video file/i);
    expect(videoService.createTranscodingJob).not.toHaveBeenCalled();
    expect(videoQueue.add).not.toHaveBeenCalled();
  });

  it('returns 400 for malformed JSON options', async () => {
    const res = await request(app)
      .post('/video/upload')
      .set('x-test-user', 'user-1')
      .attach('video', Buffer.from('fake video content'), {
        filename: 'a.mp4',
        contentType: 'video/mp4',
      })
      .field('options', '{not json');

    expect(res.status).toBe(400);
    expect(videoService.createTranscodingJob).not.toHaveBeenCalled();
  });
});