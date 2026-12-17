import { describe, it, expect, vi, beforeEach } from 'vitest';
import path from 'path';

const mkdirMock = vi.fn();
const loggerErrorMock = vi.fn();
const loggerInfoMock = vi.fn();

vi.mock('fs/promises', () => ({
  mkdir: (...args: unknown[]) => mkdirMock(...args),
}));

vi.mock('../shared/lib/logger', () => ({
  createLogger: () => ({
    info: (...args: unknown[]) => loggerInfoMock(...args),
    error: (...args: unknown[]) => loggerErrorMock(...args),
  }),
}));

import { initDirectories } from '../shared/utils/initDirectories';

describe('initDirectories', () => {
  beforeEach(() => {
    mkdirMock.mockReset();
    loggerErrorMock.mockReset();
    loggerInfoMock.mockReset();
    mkdirMock.mockResolvedValue(undefined);
  });

  it('creates the expected upload directories', async () => {
    await initDirectories();

    const base = path.join(process.cwd(), 'uploads');
    expect(mkdirMock).toHaveBeenCalledWith(path.join(base, 'videos'), { recursive: true });
    expect(mkdirMock).toHaveBeenCalledWith(path.join(base, 'transcoded'), { recursive: true });
    expect(mkdirMock).toHaveBeenCalledWith(path.join(base, 'tts'), { recursive: true });
  });

  it('logs an error and does not throw when mkdir fails', async () => {
    mkdirMock.mockRejectedValue(new Error('permission denied'));

    await expect(initDirectories()).resolves.toBeUndefined();
    expect(loggerErrorMock).toHaveBeenCalled();
  });
});