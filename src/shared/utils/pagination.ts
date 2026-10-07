/** Lists. Page and limit from a query string. */
export function parsePagination(
  query: { page?: unknown; limit?: unknown },
  defaults: { page?: number; limit?: number; maxLimit?: number } = {},
) {
  const maxLimit = defaults.maxLimit ?? 100;
  const page = Math.max(1, Number.parseInt(String(query.page ?? defaults.page ?? 1), 10) || 1);
  const rawLimit = Number.parseInt(String(query.limit ?? defaults.limit ?? 20), 10) || 20;
  const limit = Math.min(maxLimit, Math.max(1, rawLimit));
  return { page, limit, skip: (page - 1) * limit };
}

/** Lists. Page, limit, total, and page count for a response. */
export function paginationMeta(page: number, limit: number, total: number) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return { page, limit, total, pages };
}
