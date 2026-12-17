import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchService } from '../api/services/SearchService';
import { search } from './searchClient';

vi.mock('../api/services/SearchService', () => ({
  SearchService: {
    getSearch: vi.fn(),
  },
}));

const getSearch = vi.mocked(SearchService.getSearch);

describe('searchClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(SearchService.getSearch).mockReset();
  });

  it('passes undefined limit when limit is omitted', () => {
    search('term');

    const getSearch = vi.mocked(SearchService.getSearch);
    expect(getSearch).toHaveBeenCalledTimes(1);
    expect(getSearch).toHaveBeenCalledWith({ q: 'term', limit: undefined });

    const call = getSearch.mock.calls[0];
    expect(Object.keys(call[0])).toContain('limit');
    expect(call[0].limit).toBeUndefined();
  });

  it('forwards an explicit limit unchanged', () => {
    search('term', 25);

    const getSearch = vi.mocked(SearchService.getSearch);
    expect(getSearch).toHaveBeenCalledTimes(1);
    expect(getSearch).toHaveBeenCalledWith({ q: 'term', limit: 25 });
  });

  it('echoes the input query in the returned response', async () => {
    getSearch.mockResolvedValue({ query: 'hello', results: [] } as never);

    const response = await search('hello', 10);

    expect(response.query).toBe('hello');
  });

  it('forwards the limit argument to SearchService.getSearch', async () => {
    getSearch.mockResolvedValue({ query: 'hello', results: [] } as never);

    await search('hello', 10);

    expect(getSearch).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'hello', limit: 10 }),
    );
  });
});