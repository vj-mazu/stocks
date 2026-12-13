/**
 * Duplicate submit guard.
 *
 * Blocks the SAME write request from the SAME user while the first one is
 * still running, and for a short window after it finished. This stops
 * double-clicks, impatient re-clicks on a slow server and automatic retries
 * from saving the same thing twice.
 *
 * "Same request" = same user token + method + URL + body.
 * For multipart (file upload) requests the body is not parsed yet, so the
 * content length is used instead (two identical form submits have equal length).
 *
 * The client can also send an `Idempotency-Key` header; then that key is used.
 *
 * Note: this is in-memory (per server process). For more than one server
 * instance, move the map to Redis.
 */

const crypto = require('crypto');

const WINDOW_MS = Number(process.env.DUPLICATE_WINDOW_MS || 3000);
const recent = new Map(); // key -> { state: 'running' | 'done', at }

const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, value] of recent.entries()) {
    if (value.state === 'done' && now - value.at > WINDOW_MS) recent.delete(key);
    // Safety: never keep a 'running' marker for more than 5 minutes.
    if (value.state === 'running' && now - value.at > 5 * 60 * 1000) recent.delete(key);
  }
}, 10000);
if (cleanup.unref) cleanup.unref();

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// POST endpoints that only READ or CHECK something: repeating them is normal.
const SKIP_PATHS = [
  /^\/api\/auth\//,
  /^\/auth\//,
  /\/validate[a-z-]*(\?|$)/,
  /\/batch\/get(\?|$)/,
  /^\/api\/(hamali-entries|other-hamali-entries|paddy-hamali-entries|rice-hamali-entries|rice-hamali-entries-simple)\/batch(\?|$)/
];

function requestKey(req) {
  const explicit = req.get('Idempotency-Key');
  const user = crypto.createHash('sha1').update(String(req.get('Authorization') || req.ip)).digest('hex');
  if (explicit) return `${user}:idem:${explicit}`;

  const contentType = String(req.get('Content-Type') || '');
  let bodyPart;
  if (contentType.startsWith('multipart/form-data')) {
    bodyPart = `multipart:${req.get('Content-Length') || '0'}`;
  } else {
    bodyPart = crypto.createHash('sha1').update(JSON.stringify(req.body || {})).digest('hex');
  }
  return `${user}:${req.method}:${req.originalUrl}:${bodyPart}`;
}

function duplicateRequestGuard(req, res, next) {
  if (!WRITE_METHODS.has(req.method)) return next();
  if (SKIP_PATHS.some((re) => re.test(req.originalUrl))) return next();

  const key = requestKey(req);
  const existing = recent.get(key);
  const now = Date.now();

  if (existing && (existing.state === 'running' || now - existing.at < WINDOW_MS)) {
    return res.status(409).json({
      error: existing.state === 'running'
        ? 'This is already being saved. Please wait.'
        : 'This was just saved. Please refresh before saving again.',
      duplicate: true
    });
  }

  recent.set(key, { state: 'running', at: now });
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    if (res.statusCode >= 400) {
      // A failed request must not block the user's next real attempt.
      recent.delete(key);
    } else {
      recent.set(key, { state: 'done', at: Date.now() });
    }
  };
  res.on('finish', done);
  res.on('close', done);
  next();
}

module.exports = { duplicateRequestGuard };
