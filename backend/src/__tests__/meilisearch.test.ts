import { MeiliSearch } from 'meilisearch';

jest.mock('meilisearch', () => ({
  MeiliSearch: jest.fn().mockImplementation((config) => ({
    config,
  })),
}));

jest.mock('../config/config', () => ({
  config: {
    meilisearch: {
      host: 'http://localhost:7700',
    },
  },
}));

describe('getMeiliClient', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.resetModules();
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    (MeiliSearch as unknown as jest.Mock).mockClear();
  });

  afterEach(() => {
    warnSpy.mockRestore();
    process.env.NODE_ENV = originalNodeEnv;
  });

  const loadGetMeiliClient = (host: string) => {
    jest.doMock('../config/config', () => ({
      config: {
        meilisearch: {
          host,
        },
      },
    }));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('../lib/meilisearch').getMeiliClient as () => unknown;
  };

  describe('localhost warning', () => {
    it('warns when host is localhost in production', () => {
      process.env.NODE_ENV = 'production';
      const getMeiliClient = loadGetMeiliClient('http://localhost:7700');

      getMeiliClient();

      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('warns when host is localhost in test environment', () => {
      process.env.NODE_ENV = 'test';
      const getMeiliClient = loadGetMeiliClient('http://localhost:7700');

      getMeiliClient();

      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('does not warn when host is localhost in development', () => {
      process.env.NODE_ENV = 'development';
      const getMeiliClient = loadGetMeiliClient('http://localhost:7700');

      getMeiliClient();

      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('does not warn when host is not localhost in production', () => {
      process.env.NODE_ENV = 'production';
      const getMeiliClient = loadGetMeiliClient('http://meilisearch:7700');

      getMeiliClient();

      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('does not warn when host is not localhost in test environment', () => {
      process.env.NODE_ENV = 'test';
      const getMeiliClient = loadGetMeiliClient('http://meilisearch:7700');

      getMeiliClient();

      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('does not warn when host is not localhost in development', () => {
      process.env.NODE_ENV = 'development';
      const getMeiliClient = loadGetMeiliClient('http://meilisearch:7700');

      getMeiliClient();

      expect(warnSpy).not.toHaveBeenCalled();
    });
  });

  describe('client caching', () => {
    it('returns the same client instance across repeated calls', () => {
      process.env.NODE_ENV = 'test';
      const getMeiliClient = loadGetMeiliClient('http://meilisearch:7700');

      const first = getMeiliClient();
      const second = getMeiliClient();
      const third = getMeiliClient();

      expect(first).toBe(second);
      expect(second).toBe(third);
      expect(MeiliSearch).toHaveBeenCalledTimes(1);
    });
  });
});