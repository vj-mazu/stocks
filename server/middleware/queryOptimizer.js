/**
 * Query Optimizer Middleware
 * 
 * Automatically optimizes database queries by:
 * - Adding query result caching
 * - Implementing pagination defaults
 * - Tracking slow queries
 * - Providing performance hints
 */

const cacheService = require('../services/cacheService');
const performanceConfig = require('../config/performance');

/**
 * Generate cache key from request
 */
function generateCacheKey(req) {
  const base = req.originalUrl.split('?')[0];
  const params = JSON.stringify(req.query);
  const userRole = req.user?.role || 'public';
  return `${base}:${userRole}:${params}`;
}

/**
 * Query Optimizer Middleware Factory
 */
function queryOptimizer(options = {}) {
  const {
    enabled = true,
    cacheTTL = 300, // 5 minutes default
    cacheEnabled = true,
    slowQueryThreshold = 1000,
    maxLimit = 10000
  } = options;

  return (req, res, next) => {
    if (!enabled) {
      return next();
    }

    const startTime = Date.now();

    // Add timing header + slow request log. (No response caching here: it used a
    // key nothing ever read, so it only wasted memory and evicted useful entries.)
    const originalJson = res.json.bind(res);
    res.json = function (data) {
      const responseTime = Date.now() - startTime;
      if (!res.headersSent) {
        res.set('X-Response-Time', `${responseTime}ms`);
      }
      if (responseTime > slowQueryThreshold) {
        console.warn(`⚠️ SLOW REQUEST: ${req.method} ${req.originalUrl} - ${responseTime}ms`);
      }
      return originalJson(data);
    };

    // Cap very large page sizes. Do NOT inject a default limit: every endpoint
    // has its own default, and a forced limit=50 silently cut lists short.
    if (req.method === 'GET' && req.query.limit) {
      const limit = parseInt(req.query.limit, 10);
      if (limit > maxLimit) {
        req.query.limit = maxLimit.toString();
      }
    }

    next();
  };
}

/**
 * Cached Route Handler
 * Wraps a route handler with automatic caching
 */
async function cachedRoute(cacheKey, fetchFn, ttl = 300) {
  // Try cache first
  const cached = await cacheService.get(cacheKey);
  if (cached) {
    return { data: cached, cached: true };
  }

  // Fetch fresh data
  const data = await fetchFn();
  
  // Cache the result
  if (data) {
    await cacheService.set(cacheKey, data, ttl);
  }

  return { data, cached: false };
}

/**
 * Invalidate Cache Pattern
 * Helper to invalidate cache after mutations
 */
async function invalidateCache(pattern) {
  try {
    await cacheService.delPattern(pattern);
    console.log(`✅ Cache invalidated: ${pattern}`);
  } catch (error) {
    console.warn('⚠️ Cache invalidation failed:', error.message);
  }
}

module.exports = {
  queryOptimizer,
  cachedRoute,
  invalidateCache,
  generateCacheKey
};
