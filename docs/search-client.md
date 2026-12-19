# Search client response shape

Types and entry point live in [`src/services/searchClient.ts`](../src/services/searchClient.ts).

## `search(q, limit?)`

```ts
export function search(q: string, limit?: number): Promise<SearchResponse>;
```

- `q` — required query string.
- `limit` — **optional** maximum number of results. When omitted the generated
  `SearchService.getSearch` client applies its default of `20`.

Calls `GET /search` (`SearchService.getSearch`) and returns a `SearchResponse`.

## `SearchResponse`

| Field     | Type                | Optional | Notes                          |
| --------- | ------------------- | -------- | ------------------------------ |
| `query`   | `string`            | no       | The query that was searched.   |
| `results` | `SearchResultItem[]` | no      | Matching items, may be empty.  |

## `SearchResultItem`

| Field       | Type                | Optional | Notes                                        |
| ----------- | ------------------- | -------- | -------------------------------------------- |
| `id`        | `string`            | no       | Entity identifier.                           |
| `type`      | `SearchEntityType`  | no       | One of `post`, `media`, `webhook`.           |
| `title`     | `string`            | no       | Display title.                               |
| `snippet`   | `string`            | **yes**  | Highlighted excerpt, when available.         |
| `url`       | `string`            | **yes**  | Link to the entity, when available.          |
| `createdAt` | `string`            | **yes**  | ISO-8601 creation timestamp, when available. |

## `SearchEntityType`

```ts
export type SearchEntityType = 'post' | 'media' | 'webhook';
```

The three values are `post`, `media`, and `webhook`.
