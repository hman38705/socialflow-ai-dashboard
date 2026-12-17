import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/services/SearchService', () => ({
  SearchService: {
    getSearch: vi.fn(),
  },
}));

import { SearchService } from '../api/services/SearchService';
import { search } from './searchClient';

const getSearch = vi.mocked(SearchService.getSearch);

describe('searchClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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