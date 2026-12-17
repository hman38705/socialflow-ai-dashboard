import { describe, it, expect, vi, beforeEach } from 'vitest';
import { search } from './searchClient';
import { SearchService } from '../api/services/SearchService';
import type { SearchResponse, SearchResultItem } from '../api/services/SearchService';

vi.mock('../api/services/SearchService', () => ({
  SearchService: {
    getSearch: vi.fn(),
  },
}));

const mockedGetSearch = vi.mocked(SearchService.getSearch);

describe('searchClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns mixed post, media and webhook results unchanged', async () => {
    const mixedResults: SearchResultItem[] = [
      {
        type: 'post',
        id: 'post-1',
        title: 'A post',
      } as unknown as SearchResultItem,
      {
        type: 'media',
        id: 'media-1',
        title: 'A media item',
      } as unknown as SearchResultItem,
      {
        type: 'webhook',
        id: 'webhook-1',
        title: 'A webhook',
      } as unknown as SearchResultItem,
    ];

    const response: SearchResponse = {
      results: mixedResults,
    } as unknown as SearchResponse;

    mockedGetSearch.mockResolvedValue(response);

    const result = await search({ q: 'test', limit: 10 });

    expect(result).toEqual(response);
    expect(result.results).toHaveLength(3);
    expect(result.results[0].type).toBe('post');
    expect(result.results[1].type).toBe('media');
    expect(result.results[2].type).toBe('webhook');
    expect(mockedGetSearch).toHaveBeenCalledTimes(1);
    expect(mockedGetSearch).toHaveBeenCalledWith({ q: 'test', limit: 10 });
  });

  it('forwards q and limit to SearchService', async () => {
    const response: SearchResponse = {
      results: [],
    } as unknown as SearchResponse;

    mockedGetSearch.mockResolvedValue(response);

    await search({ q: 'hello', limit: 25 });

    expect(mockedGetSearch).toHaveBeenCalledWith({ q: 'hello', limit: 25 });
  });

  it('forwards q with undefined limit when limit is omitted', async () => {
    const response: SearchResponse = {
      results: [],
    } as unknown as SearchResponse;

    mockedGetSearch.mockResolvedValue(response);

    await search({ q: 'hello' });

    expect(mockedGetSearch).toHaveBeenCalledWith({ q: 'hello', limit: undefined });
  });
});