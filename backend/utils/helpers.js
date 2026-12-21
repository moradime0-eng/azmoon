'use strict';

const isDev = () => process.env.NODE_ENV !== 'production';

/**
 * Send a success response.
 */
function sendSuccess(res, data = {}, statusCode = 200) {
  return res.status(statusCode).json({ success: true, ...data });
}

/**
 * Send an error response.
 * In production, hides the raw error detail.
 */
function sendError(res, message, statusCode = 500, err = null) {
  const body = { success: false, message };
  if (err && isDev()) body.error = err.message || String(err);
  return res.status(statusCode).json(body);
}

/**
 * Build pagination metadata.
 */
function buildPaginationMeta(total, page, limit) {
  const totalPages = Math.ceil(total / limit);
  return {
    total,
    page,
    limit,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
}

/**
 * Parse and validate pagination query params.
 */
function getPaginationParams(query, defaultLimit = 20, maxLimit = 500) {
  const page  = Math.max(1, parseInt(query.page,  10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  const skip  = (page - 1) * limit;
  return { page, limit, skip };
}

module.exports = {
  sendSuccess,
  sendError,
  buildPaginationMeta,
  getPaginationParams,
};