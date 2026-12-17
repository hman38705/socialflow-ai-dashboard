import { mkdir } from 'fs/promises';
import { createLogger } from '../shared/lib/logger';
import { initDirectories } from '../shared/utils/initDirectories';

jest.mock('fs/promises', () => ({
  mkdir: jest.fn(),
}));

jest.mock('../shared/lib/logger', () => ({
  createLogger: jest.fn(),
}));

const mockedMkdir = mkdir as jest.MockedFunction<typeof mkdir>;
const mockedCreateLogger = createLogger as jest.MockedFunction<typeof createLogger>;

describe('initDirectories', () => {
  let mockLogger: { info: jest.Mock; error: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    mockLogger = { info: jest.fn(), error: jest.fn() };
    mockedCreateLogger.mockReturnValue(mockLogger as any);
    mockedMkdir.mockResolvedValue(undefined as any);
  });

  it('creates a logger with the initDirectories context', async () => {
    await initDirectories();

    expect(mockedCreateLogger).toHaveBeenCalledWith('initDirectories');
  });

  it('attempts to create all three upload directories', async () => {
    await initDirectories();

    expect(mockedMkdir).toHaveBeenCalledTimes(3);

    const baseDir = `${process.cwd()}/uploads`;
    expect(mockedMkdir).toHaveBeenCalledWith(`${baseDir}/videos`, { recursive: true });
    expect(mockedMkdir).toHaveBeenCalledWith(`${baseDir}/transcoded`, { recursive: true });
    expect(mockedMkdir).toHaveBeenCalledWith(`${baseDir}/tts`, { recursive: true });
  });

  it('logs mkdir failures without throwing', async () => {
    const error = new Error('EACCES: permission denied');
    mockedMkdir.mockRejectedValue(error);

    await expect(initDirectories()).resolves.toBeUndefined();

    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.stringContaining(error.message),
      error
    );
  });
});