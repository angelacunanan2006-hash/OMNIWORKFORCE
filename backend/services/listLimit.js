// Long lists are returned a page at a time so one request can never pull an unbounded number of rows
// out of the database (or into the browser). The answer is still a plain JSON array; how many rows
// exist in total, and whether there are more, travel in headers:
//   X-Total-Count: 1350    X-Page-Limit: 1000    X-Has-More: true
// Ask for more with ?limit=...&offset=....

export const LIST_LIMITS = {
  applicants: { defaultLimit: 1000, maxLimit: 5000 },
  payrollRecords: { defaultLimit: 1000, maxLimit: 5000 },
  payrollRuns: { defaultLimit: 200, maxLimit: 1000 },
  posts: { defaultLimit: 100, maxLimit: 300 },
  notifications: { defaultLimit: 100, maxLimit: 500 },
};

const MAX_OFFSET = 1_000_000;

export function parsePaging(query = {}, { defaultLimit, maxLimit }) {
  const asWholeNumber = (value) => {
    const n = Number(Array.isArray(value) ? value[0] : value);
    return Number.isFinite(n) ? Math.floor(n) : NaN;
  };
  const requested = asWholeNumber(query.limit);
  const limit = Number.isNaN(requested) ? defaultLimit : Math.min(Math.max(requested, 1), maxLimit);
  const requestedOffset = asWholeNumber(query.offset);
  const offset = Number.isNaN(requestedOffset) ? 0 : Math.min(Math.max(requestedOffset, 0), MAX_OFFSET);
  return { limit, offset };
}

export function setPageHeaders(res, { total, limit, offset, returned }) {
  res.set({
    "X-Total-Count": String(total),
    "X-Page-Limit": String(limit),
    "X-Has-More": String(offset + returned < total),
  });
}
