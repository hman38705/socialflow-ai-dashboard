import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'path';

const mkdirMock = jest.fn();
const loggerErrorMock = jest.fn();
const loggerInfoMock = jest.fn();
const loggerWarnMock = jest.fn();
const loggerDebugMock = jest.fn();
const createLoggerMock = jest.fn();

jest.mock('fs/promises', () => ({
  __esModule: true,
  default: { mkdir: (...args: unknown[]) => mkdirMock(...args) },
  mkdir: (...args: unknown[]) => mkdirMock(...args),
}));

jest.mock('../shared/lib/logger', () => ({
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

const loggerMock = {
  info: loggerInfoMock,
  warn: loggerWarnMock,
  error: loggerErrorMock,
  debug: loggerDebugMock,
};

describe('initDirectories', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mkdirMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  it('logs one success message per directory', async () => {
    await initDirectories();

    const expectedDirs = ['videos', 'transcoded', 'tts'].map((dir) =>
      path.join(process.cwd(), 'uploads', dir)
    );

    expect(loggerInfoMock).toHaveBeenCalledTimes(3);
    expectedDirs.forEach((dir) => {
      expect(loggerInfoMock).toHaveBeenCalledWith(`Directory ensured: ${dir}`);
    });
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

  it('logs the error object when a directory cannot be created', async () => {
    const error = new Error('permission denied');
    const failingDir = path.join(process.cwd(), 'uploads', 'tts');

    mkdirMock.mockImplementation((dir: string) =>
      dir === failingDir ? Promise.reject(error) : Promise.resolve(undefined)
    );

    await initDirectories();

    expect(loggerErrorMock).toHaveBeenCalledWith(
      expect.stringContaining(failingDir),
      { error }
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