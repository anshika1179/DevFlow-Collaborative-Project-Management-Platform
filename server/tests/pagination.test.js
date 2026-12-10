import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  MAX_LIMIT,
  buildPaginationMeta,
  createPaginatedResult,
  parsePagination,
} from '../src/utils/pagination.js';
import { errorHandler } from '../src/middleware/error-handler.js';

test('parsePagination applies safe defaults when query or fields are omitted or blank', () => {
  assert.deepEqual(parsePagination(), {
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
    skip: 0,
    take: DEFAULT_LIMIT,
  });

  assert.deepEqual(parsePagination(undefined), {
    page: 1,
    limit: 20,
    skip: 0,
    take: 20,
  });

  assert.deepEqual(parsePagination(null), {
    page: 1,
    limit: 20,
    skip: 0,
    take: 20,
  });

  assert.deepEqual(parsePagination({ page: '', limit: '   ' }), {
    page: 1,
    limit: 20,
    skip: 0,
    take: 20,
  });
});

test('parsePagination parses valid integer strings and numbers and computes Prisma skip/take', () => {
  assert.deepEqual(parsePagination({ page: '3', limit: '25' }), {
    page: 3,
    limit: 25,
    skip: 50,
    take: 25,
  });

  assert.deepEqual(parsePagination({ page: ' 2 ', limit: 15 }), {
    page: 2,
    limit: 15,
    skip: 15,
    take: 15,
  });
});

test('parsePagination caps limit at MAX_LIMIT and supports custom options', () => {
  assert.deepEqual(parsePagination({ page: '2', limit: '500' }), {
    page: 2,
    limit: MAX_LIMIT,
    skip: 100,
    take: MAX_LIMIT,
  });

  assert.deepEqual(
    parsePagination({ limit: '60' }, { defaultPage: 1, defaultLimit: 10, maxLimit: 50 }),
    {
      page: 1,
      limit: 50,
      skip: 0,
      take: 50,
    }
  );

  assert.deepEqual(parsePagination({}, { defaultPage: 2, defaultLimit: 10, maxLimit: 50 }), {
    page: 2,
    limit: 10,
    skip: 10,
    take: 10,
  });
});

test('parsePagination rejects invalid page and limit values with 400 statusCode', () => {
  const invalidValues = [
    { page: '0' },
    { page: '-1' },
    { page: '1.5' },
    { page: 'abc' },
    { page: '10px' },
    { page: '+1' },
    { page: ['1', '2'] },
    { page: 0 },
    { page: -2 },
    { page: 1.5 },
    { page: Number.NaN },
    { page: Number.POSITIVE_INFINITY },
    { page: true },
    { page: { value: 1 } },
    { limit: '0' },
    { limit: '-5' },
    { limit: '2.5' },
    { limit: 'many' },
    { limit: ['10', '20'] },
    { limit: 0 },
    { limit: -10 },
    { limit: Number.NaN },
    { limit: false },
  ];

  for (const query of invalidValues) {
    assert.throws(
      () => parsePagination(query),
      (err) => {
        assert.equal(err.statusCode, 400);
        assert.equal(err.name, 'PaginationError');
        assert.match(err.message, /^(page|limit) must be a positive integer$/);
        return true;
      }
    );
  }
});

test('parsePagination rejects non-object queries and safe-integer skip overflows', () => {
  for (const badQuery of ['page=1', ['1'], 42]) {
    assert.throws(
      () => parsePagination(badQuery),
      (err) => err.statusCode === 400 && /Pagination query must be an object/.test(err.message)
    );
  }

  assert.throws(
    () => parsePagination({ page: String(Number.MAX_SAFE_INTEGER), limit: '10' }),
    (err) => err.statusCode === 400 && /page is too large/.test(err.message)
  );
});

test('parsePagination validates configuration options strictly', () => {
  assert.throws(() => parsePagination({}, { maxLimit: 0 }), /maxLimit must be a positive safe integer/);
  assert.throws(
    () => parsePagination({}, { defaultLimit: 50, maxLimit: 25 }),
    /defaultLimit cannot exceed maxLimit/
  );
  assert.throws(() => parsePagination({}, null), /Pagination options must be an object/);
});

test('buildPaginationMeta computes accurate metadata across boundary and empty totals', () => {
  assert.deepEqual(buildPaginationMeta({ page: 1, limit: 20, total: 0 }), {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  });

  assert.deepEqual(buildPaginationMeta({ page: 1, limit: 20, total: 20 }), {
    page: 1,
    limit: 20,
    total: 20,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });

  assert.deepEqual(buildPaginationMeta({ page: 2, limit: 20, total: 45 }), {
    page: 2,
    limit: 20,
    total: 45,
    totalPages: 3,
    hasNextPage: true,
    hasPrevPage: true,
  });

  assert.deepEqual(buildPaginationMeta({ page: 3, limit: 20, total: 45 }), {
    page: 3,
    limit: 20,
    total: 45,
    totalPages: 3,
    hasNextPage: false,
    hasPrevPage: true,
  });

  assert.deepEqual(buildPaginationMeta({ page: 5, limit: 20, total: 45 }), {
    page: 5,
    limit: 20,
    total: 45,
    totalPages: 3,
    hasNextPage: false,
    hasPrevPage: true,
  });

  assert.throws(() => buildPaginationMeta({ page: 1, limit: 20, total: -1 }), /total must be a non-negative safe integer/);
  assert.throws(() => buildPaginationMeta({ page: 0, limit: 20, total: 10 }), /page must be a positive safe integer/);
});

test('createPaginatedResult packages items and pagination metadata', () => {
  const result = createPaginatedResult([{ id: '1' }, { id: '2' }], {
    page: 1,
    limit: 2,
    total: 5,
  });

  assert.deepEqual(result, {
    items: [{ id: '1' }, { id: '2' }],
    pagination: {
      page: 1,
      limit: 2,
      total: 5,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: false,
    },
  });

  assert.throws(() => createPaginatedResult('not-an-array', { page: 1, limit: 2, total: 0 }), /items must be an array/);
});

test('parsePagination errors integrate cleanly with Express errorHandler returning HTTP 400', async () => {
  const testApp = express();
  testApp.get('/items', (req, res, next) => {
    try {
      const pagination = parsePagination(req.query);
      res.status(200).json({
        success: true,
        data: createPaginatedResult([], { ...pagination, total: 0 }),
      });
    } catch (err) {
      next(err);
    }
  });
  testApp.use(errorHandler);

  const server = testApp.listen(0);
  try {
    const { port } = server.address();

    const validRes = await fetch(`http://127.0.0.1:${port}/items?page=2&limit=10`);
    const validBody = await validRes.json();
    assert.equal(validRes.status, 200);
    assert.equal(validBody.success, true);
    assert.equal(validBody.data.pagination.page, 2);
    assert.equal(validBody.data.pagination.limit, 10);

    const invalidRes = await fetch(`http://127.0.0.1:${port}/items?page=-1`);
    const invalidBody = await invalidRes.json();
    assert.equal(invalidRes.status, 400);
    assert.equal(invalidBody.success, false);
    assert.match(invalidBody.message, /page must be a positive integer/);
  } finally {
    server.close();
  }
});
