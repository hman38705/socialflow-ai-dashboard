import { describe, it, expect, vi, beforeEach } from 'vitest';
import path from 'path';

const mkdirMock = vi.fn();
const loggerErrorMock = vi.fn();
const loggerInfoMock = vi.fn();
const loggerWarnMock = vi.fn();
const loggerDebugMock = vi.fn();
const createLoggerMock = vi.fn();

vi.mock('fs/promises', () => ({
  __esModule: true,
  default: { mkdir: (...args: unknown[]) => mkdirMock(...args) },
  mkdir: (...args: unknown[]) => mkdirMock(...args),
}));

vi.mock('../shared/lib/logger', () => ({
  createLogger: (...args: unknown[]) => {
    createLoggerMock(...args);
    return {
      info: (...infoArgs: unknown[]) => loggerInfoMock(...infoArgs),
      warn: (...warnArgs: unknown[]) => loggerWarnMock(...warnArgs),
      error: (...errorArgs: unknown[]) => loggerErrorMock(...errorArgs),
      debug: (...debugArgs: unknown[]) => loggerDebugMock(...debugArgs),
    };
  },
}));

import { initDirectories } from '../shared/utils/initDirectories';

describe('initDirectories', () => {
  beforeEach(() => {
    mkdirMock.mockReset();
    loggerErrorMock.mockReset();
    loggerInfoMock.mockReset();
    loggerWarnMock.mockReset();
    loggerDebugMock.mockReset();
    createLoggerMock.mockReset();
    mkdirMock.mockResolvedValue(undefined);
  });

  it('creates a logger with the initDirectories context', async () => {
    await initDirectories();

    expect(createLoggerMock).toHaveBeenCalledWith('initDirectories');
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

    expect(loggerErrorMock).toHaveBeenCalled();
    const errorCall = loggerErrorMock.mock.calls.find((args) =>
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
    expect(loggerErrorMock).toHaveBeenCalledWith(
      expect.stringContaining(error.message),
      error
    );
  });

  it('attempts every directory and resolves when all mkdir calls fail', async () => {
    const error = new Error('permission denied');
    mkdirMock.mockRejectedValue(error);

    await expect(initDirectories()).resolves.toBeUndefined();

    const expectedDirs = ['videos', 'transcoded', 'tts'].map((dir) =>
      path.join(process.cwd(), 'uploads', dir)
    );

    expect(mkdirMock).toHaveBeenCalledTimes(3);
    expectedDirs.forEach((dir) => {
      expect(mkdirMock).toHaveBeenCalledWith(dir, { recursive: true });
    });
    expect(loggerErrorMock).toHaveBeenCalledTimes(3);
  });
});