import path from 'path';
import fs from 'fs/promises';
import { createLogger } from '../shared/lib/logger';
import { initDirectories } from '../shared/utils/initDirectories';

jest.mock('fs/promises', () => ({
  __esModule: true,
  default: { mkdir: jest.fn() },
  mkdir: jest.fn(),
}));

jest.mock('../shared/lib/logger', () => ({
  createLogger: jest.fn(() => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  })),
}));

const mkdirMock = fs.mkdir as unknown as jest.Mock;
const loggerMock = (createLogger as unknown as jest.Mock)();

describe('initDirectories', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mkdirMock.mockResolvedValue(undefined);
  });

  it('creates a logger with the initDirectories context', async () => {
    await initDirectories();

    expect(createLogger).toHaveBeenCalledWith('initDirectories');
  });

  it('creates the uploads directories in the documented order', async () => {
    await initDirectories();

    const expectedDirs = ['videos', 'transcoded', 'tts'].map((dir) =>
      path.join(process.cwd(), 'uploads', dir)
    );

    expect(mkdirMock).toHaveBeenCalledTimes(3);
    expectedDirs.forEach((dir) => {
      expect(mkdirMock).toHaveBeenCalledWith(dir, { recursive: true });
    });

    const order = expectedDirs.map((dir) => {
      const call = mkdirMock.mock.calls.findIndex((args) => args[0] === dir);
      return mkdirMock.mock.invocationCallOrder[call];
    });

    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });

  it('logs a failing mkdir and still attempts the remaining directories', async () => {
    const error = new Error('permission denied');
    const failingDir = path.join(process.cwd(), 'uploads', 'videos');

    mkdirMock.mockImplementation((dir: string) => {
      if (dir === failingDir) {
        return Promise.reject(error);
      }
      return Promise.resolve(undefined);
    });

    await expect(initDirectories()).resolves.toBeUndefined();

    expect(loggerMock.error).toHaveBeenCalled();
    const errorCall = (loggerMock.error as jest.Mock).mock.calls.find((args) =>
      args.some((arg) => typeof arg === 'string' && arg.includes(failingDir))
    );
    expect(errorCall).toBeDefined();
    expect(errorCall).toContain(error);

    expect(mkdirMock).toHaveBeenCalledTimes(3);
    expect(mkdirMock).toHaveBeenCalledWith(
      path.join(process.cwd(), 'uploads', 'transcoded'),
      { recursive: true }
    );
    expect(mkdirMock).toHaveBeenCalledWith(
      path.join(process.cwd(), 'uploads', 'tts'),
      { recursive: true }
    );
  });

  it('logs an error and does not throw when mkdir fails', async () => {
    const error = new Error('permission denied');
    mkdirMock.mockRejectedValue(error);

    await expect(initDirectories()).resolves.toBeUndefined();
    expect(loggerMock.error).toHaveBeenCalledWith(
      expect.stringContaining(error.message),
      { error }
    );
  });
});