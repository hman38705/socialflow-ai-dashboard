import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchService } from '../api/services/SearchService';
import type { SearchResponse, SearchResultItem } from '../api/services/SearchService';
import { search } from './searchClient';
import type { SearchEntityType } from './searchClient';

vi.mock('../api/services/SearchService', () => ({
  SearchService: {
    getSearch: vi.fn(),
  },
}));

const mockedGetSearch = vi.mocked(SearchService.getSearch);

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

  it('echoes the input query in the returned response', async () => {
    mockedGetSearch.mockResolvedValue({ query: 'hello', results: [] } as never);

    const response = await search('hello', 10);

    expect(response.query).toBe('hello');
  });

  it('forwards the limit argument to SearchService.getSearch', async () => {
    mockedGetSearch.mockResolvedValue({ query: 'hello', results: [] } as never);

    await search('hello', 10);

    expect(mockedGetSearch).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'hello', limit: 10 }),
    );
  });

  it('accepts every SearchEntityType member in a SearchResponse', () => {
    const entityTypes: SearchEntityType[] = ['post', 'media', 'webhook'];

    const response: SearchResponse = {
      query: 'term',
      results: entityTypes.map((type) => ({
        id: `${type}-1`,
        type,
        title: `A ${type}`,
      })),
    };

    expect(response.results.map((item) => item.type)).toEqual(entityTypes);
  });

  it('forwards q and limit unchanged to SearchService.getSearch', async () => {
    mockedGetSearch.mockResolvedValue({ query: 'term', results: [] } as never);

    await search('term', 42);

    expect(mockedGetSearch).toHaveBeenCalledTimes(1);
    expect(mockedGetSearch).toHaveBeenCalledWith({ q: 'term', limit: 42 });
  });

  it('resolves to the mocked SearchResponse with valid entity types', async () => {
    const response: SearchResponse = {
      query: 'hello',
      results: [
        { id: 'post-1', type: 'post', title: 'A post' },
        { id: 'media-1', type: 'media', title: 'A media item' },
        { id: 'webhook-1', type: 'webhook', title: 'A webhook' },
      ],
    } as unknown as SearchResponse;

    mockedGetSearch.mockResolvedValue(response);

    const result = await search('hello', 10);

    expect(result).toEqual(response);
    expect(result.results).toHaveLength(3);

    const validTypes = ['post', 'media', 'webhook'];
    for (const item of result.results) {
      expect(validTypes).toContain(item.type);
    }

    expect(mockedGetSearch).toHaveBeenCalledWith({ q: 'hello', limit: 10 });
  });

  it('propagates the rejected error by identity', async () => {
    const error = new Error('search failed');
    mockedGetSearch.mockRejectedValue(error);

    await expect(search('hello', 10)).rejects.toBe(error);
  });

  it('passes q and limit through to getSearch', async () => {
    mockedGetSearch.mockResolvedValue({ query: 'hello', results: [] } as never);

    await search('hello', 42);

    expect(mockedGetSearch).toHaveBeenCalledTimes(1);
    expect(mockedGetSearch).toHaveBeenCalledWith({ q: 'hello', limit: 42 });
  });

  it('returns a successful response unchanged', async () => {
    const response = {
      query: 'hello',
      results: [{ id: 'post-1', type: 'post', title: 'A post' }],
    } as unknown as SearchResponse;
    mockedGetSearch.mockResolvedValue(response as never);

    const result = await search('hello', 10);

    expect(result).toBe(response);
  });

  it('propagates a rejected promise from SearchService unchanged', async () => {
    const error = new Error('search failed');
    mockedGetSearch.mockRejectedValue(error);

    await expect(search('term', 10)).rejects.toBe(error);
  });

  it('passes undefined limit when called without a limit', async () => {
    mockedGetSearch.mockResolvedValue({ query: 'hello', results: [] } as never);

    await search('hello');

    expect(mockedGetSearch).toHaveBeenCalledTimes(1);
    expect(mockedGetSearch).toHaveBeenCalledWith({ q: 'hello', limit: undefined });
  });

  it('returns the resolved response unchanged', async () => {
    const response: SearchResponse = {
      query: 'hello',
      results: [{ id: 'post-1', type: 'post', title: 'A post' }],
    };

    mockedGetSearch.mockResolvedValue(response);

    const result = await search('hello', 5);

    expect(result).toBe(response);
  });

  it('passes an empty query through unchanged', async () => {
    const response: SearchResponse = { query: '', results: [] };

    mockedGetSearch.mockResolvedValue(response);

    const result = await search('', 10);

    expect(mockedGetSearch).toHaveBeenCalledTimes(1);
    expect(mockedGetSearch).toHaveBeenCalledWith({ q: '', limit: 10 });
    expect(mockedGetSearch.mock.calls[0][0].q).toBe('');
    expect(result).toBe(response);
  });

  it('does not trim or alter the q argument', async () => {
    mockedGetSearch.mockResolvedValue({ query: '  spaced  ', results: [] } as never);

    await search('  spaced  ', 5);

    expect(mockedGetSearch).toHaveBeenCalledWith({ q: '  spaced  ', limit: 5 });
  });
});