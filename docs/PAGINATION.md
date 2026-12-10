# Pagination Guide

All collection endpoints in DevFlow use the reusable pagination helpers in [`server/src/utils/pagination.js`](../server/src/utils/pagination.js) to enforce safe defaults, cap page sizes, reject invalid query parameters consistently, and return standard metadata.

## Defaults & Caps

| Constant | Value | Meaning |
| --- | --- | --- |
| `DEFAULT_PAGE` | `1` | Used when `page` is omitted or empty (`?page=`). |
| `DEFAULT_LIMIT` | `20` | Used when `limit` is omitted or empty (`?limit=`). |
| `MAX_LIMIT` | `100` | Maximum allowed page size; larger requested limits are capped at `100`. |

All three values can be overridden per endpoint via `parsePagination(req.query, { defaultPage, defaultLimit, maxLimit })`.

---

## Input Validation & Normalization Rules

| Input Example | Behavior | Reason |
| --- | --- | --- |
| `{}` or `{ page: '', limit: '  ' }` | Normalized to `{ page: 1, limit: 20, skip: 0, take: 20 }` | Safe defaults for omitted/blank query params |
| `{ page: '2', limit: '25' }` | `{ page: 2, limit: 25, skip: 25, take: 25 }` | Valid positive integers |
| `{ limit: '500' }` | `{ page: 1, limit: 100, skip: 0, take: 100 }` | Clamped to `MAX_LIMIT` (`100`) to protect DB/API performance |
| `page=0`, `page=-1`, `limit=0`, `limit=-5` | **Throws `400` (`PaginationError`)** | Non-positive values are rejected instead of silently masked |
| `page=1.5`, `limit=abc`, `limit=10px` | **Throws `400` (`PaginationError`)** | Malformed non-integer values are rejected |
| `?page=1&page=2` (array param) | **Throws `400` (`PaginationError`)** | Ambiguous duplicate parameters are rejected |

Because `PaginationError` sets `statusCode = 400`, Express's [`errorHandler`](../server/src/middleware/error-handler.js) automatically responds with HTTP `400` and `{ "success": false, "message": "..." }`.

---

## Usage with Express & Prisma

```js
import { parsePagination, createPaginatedResult } from '../utils/pagination.js';
import { prisma } from '../config/database.js';

export async function listProjects(req, res, next) {
  try {
    const { page, limit, skip, take } = parsePagination(req.query);

    const [items, total] = await Promise.all([
      prisma.project.findMany({
        skip,
        take,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.project.count(),
    ]);

    res.status(200).json({
      success: true,
      message: 'Projects fetched successfully',
      data: createPaginatedResult(items, { page, limit, total }),
    });
  } catch (err) {
    next(err);
  }
}
```

## Response Metadata Shape

[`buildPaginationMeta`](../server/src/utils/pagination.js) returns:

```json
{
  "page": 2,
  "limit": 20,
  "total": 45,
  "totalPages": 3,
  "hasNextPage": true,
  "hasPrevPage": true
}
```

### Edge-Case Semantics
- **Empty collection (`total = 0`)**: `totalPages` is `0`, `hasNextPage` is `false`, and `hasPrevPage` is `false`.
- **Single page (`total <= limit`)**: `totalPages` is `1`, `hasNextPage` is `false`, and `hasPrevPage` is `false` on page `1`.
- **Page beyond range (`page > totalPages`)**: Returns `items: []`, `hasNextPage: false`, and `hasPrevPage: true` when `total > 0` and `page > 1`.
