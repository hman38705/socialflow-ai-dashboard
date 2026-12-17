import { describe, it, expect, vi, beforeEach } from 'vitest';
import path from 'path';

const mkdirMock = vi.fn();
const loggerErrorMock = vi.fn();
const loggerInfoMock = vi.fn();
const createLoggerMock = vi.fn();

vi.mock('fs/promises', () => ({
  mkdir: (...args: unknown[]) => mkdirMock(...args),
}));

vi.mock('../shared/lib/logger', () => ({
  createLogger: (...args: unknown[]) => {
    createLoggerMock(...args);
    return {
      info: (...infoArgs: unknown[]) => loggerInfoMock(...infoArgs),
      error: (...errorArgs: unknown[]) => loggerErrorMock(...errorArgs),
    };
  },
}));

import { initDirectories } from '../shared/utils/initDirectories';

describe('initDirectories', () => {
  beforeEach(() => {
    mkdirMock.mockReset();
    loggerErrorMock.mockReset();
    loggerInfoMock.mockReset();
    createLoggerMock.mockReset();
    mkdirMock.mockResolvedValue(undefined);
  });

  it('creates a logger with the initDirectories context', async () => {
    await initDirectories();

    expect(createLoggerMock).toHaveBeenCalledWith('initDirectories');
  });

  it('creates the expected upload directories', async () => {
    await initDirectories();

    expect(mkdirMock).toHaveBeenCalledTimes(3);

    const base = path.join(process.cwd(), 'uploads');
    expect(mkdirMock).toHaveBeenCalledWith(path.join(base, 'videos'), { recursive: true });
    expect(mkdirMock).toHaveBeenCalledWith(path.join(base, 'transcoded'), { recursive: true });
    expect(mkdirMock).toHaveBeenCalledWith(path.join(base, 'tts'), { recursive: true });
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
});