import path from 'path';

jest.mock('fs/promises', () => ({
  __esModule: true,
  default: { mkdir: jest.fn() },
}));

const mockLogger = {
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
};

jest.mock('../lib/logger', () => ({
  createLogger: () => mockLogger,
}));

import fs from 'fs/promises';
import { initDirectories } from '../shared/utils/initDirectories';

const mockMkdir = fs.mkdir as unknown as jest.Mock;

describe('initDirectories', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates the uploads directories in the documented order', async () => {
    mockMkdir.mockResolvedValue(undefined);

    await initDirectories();

    const expectedDirs = ['videos', 'transcoded', 'tts'].map((dir) =>
      path.join(process.cwd(), 'uploads', dir)
    );

    expect(mockMkdir).toHaveBeenCalledTimes(3);
    expectedDirs.forEach((dir) => {
      expect(mockMkdir).toHaveBeenCalledWith(dir, { recursive: true });
    });

    const order = expectedDirs.map((dir) => {
      const call = mockMkdir.mock.calls.findIndex((args) => args[0] === dir);
      return mockMkdir.mock.invocationCallOrder[call];
    });

    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });

  it('logs a failing mkdir and still attempts the remaining directories', async () => {
    const error = new Error('permission denied');
    const failingDir = path.join(process.cwd(), 'uploads', 'videos');

    mockMkdir.mockImplementation((dir: string) => {
      if (dir === failingDir) {
        return Promise.reject(error);
      }
      return Promise.resolve(undefined);
    });

    await initDirectories();

    expect(mockLogger.error).toHaveBeenCalled();
    const errorCall = mockLogger.error.mock.calls.find((args) =>
      args.some((arg) => typeof arg === 'string' && arg.includes(failingDir))
    );
    expect(errorCall).toBeDefined();
    expect(errorCall).toContain(error);

    expect(mockMkdir).toHaveBeenCalledTimes(3);
    expect(mockMkdir).toHaveBeenCalledWith(
      path.join(process.cwd(), 'uploads', 'transcoded'),
      { recursive: true }
    );
    expect(mockMkdir).toHaveBeenCalledWith(
      path.join(process.cwd(), 'uploads', 'tts'),
      { recursive: true }
    );
  });
});