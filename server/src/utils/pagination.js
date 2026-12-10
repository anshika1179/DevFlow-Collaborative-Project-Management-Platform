export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

function createPaginationError(message) {
  const error = new Error(message);
  error.name = 'PaginationError';
  error.statusCode = 400;
  return error;
}

function assertPositiveSafeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive safe integer`);
  }
}

function normalizeOptions(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new Error('Pagination options must be an object');
  }

  const defaultPage = options.defaultPage ?? DEFAULT_PAGE;
  const defaultLimit = options.defaultLimit ?? DEFAULT_LIMIT;
  const maxLimit = options.maxLimit ?? MAX_LIMIT;

  assertPositiveSafeInteger(defaultPage, 'defaultPage');
  assertPositiveSafeInteger(defaultLimit, 'defaultLimit');
  assertPositiveSafeInteger(maxLimit, 'maxLimit');

  if (defaultLimit > maxLimit) {
    throw new Error('defaultLimit cannot exceed maxLimit');
  }

  return { defaultPage, defaultLimit, maxLimit };
}

function parsePositiveIntegerParam(value, fieldName, defaultValue) {
  if (value === undefined || value === null) {
    return defaultValue;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      return defaultValue;
    }
    if (!/^\d+$/.test(trimmed)) {
      throw createPaginationError(`${fieldName} must be a positive integer`);
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw createPaginationError(`${fieldName} must be a positive integer`);
    }
    return parsed;
  }

  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw createPaginationError(`${fieldName} must be a positive integer`);
    }
    return value;
  }

  throw createPaginationError(`${fieldName} must be a positive integer`);
}

/**
 * Parses and validates `page` and `limit` query parameters for list endpoints.
 * Malformed or non-positive values throw a 400 error; omitted/empty values use safe defaults;
 * limits above `maxLimit` are capped at `maxLimit`.
 *
 * @param {Record<string, unknown>} [query={}]
 * @param {{ defaultPage?: number, defaultLimit?: number, maxLimit?: number }} [options={}]
 * @returns {{ page: number, limit: number, skip: number, take: number }}
 */
export function parsePagination(query = {}, options = {}) {
  const { defaultPage, defaultLimit, maxLimit } = normalizeOptions(options);

  const safeQuery = query === undefined || query === null ? {} : query;
  if (typeof safeQuery !== 'object' || Array.isArray(safeQuery)) {
    throw createPaginationError('Pagination query must be an object');
  }

  const page = parsePositiveIntegerParam(safeQuery.page, 'page', defaultPage);
  const rawLimit = parsePositiveIntegerParam(safeQuery.limit, 'limit', defaultLimit);
  const limit = Math.min(rawLimit, maxLimit);
  const skip = (page - 1) * limit;

  if (!Number.isSafeInteger(skip)) {
    throw createPaginationError('page is too large');
  }

  return {
    page,
    limit,
    skip,
    take: limit,
  };
}

/**
 * Builds consistent pagination metadata from validated page/limit and total item count.
 *
 * @param {{ page: number, limit: number, total: number }} input
 * @returns {{ page: number, limit: number, total: number, totalPages: number, hasNextPage: boolean, hasPrevPage: boolean }}
 */
export function buildPaginationMeta({ page, limit, total }) {
  assertPositiveSafeInteger(page, 'page');
  assertPositiveSafeInteger(limit, 'limit');

  if (!Number.isSafeInteger(total) || total < 0) {
    throw new Error('total must be a non-negative safe integer');
  }

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: total > 0 && page > 1,
  };
}

/**
 * Packages a paginated list of items with standard pagination metadata.
 *
 * @template T
 * @param {T[]} items
 * @param {{ page: number, limit: number, total: number }} paginationInput
 * @returns {{ items: T[], pagination: ReturnType<typeof buildPaginationMeta> }}
 */
export function createPaginatedResult(items, paginationInput) {
  if (!Array.isArray(items)) {
    throw new Error('items must be an array');
  }

  return {
    items,
    pagination: buildPaginationMeta(paginationInput),
  };
}
