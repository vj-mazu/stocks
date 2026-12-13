/**
 * In production, never send internal error text (SQL, table names, stack) to
 * the browser. Only 5xx replies are changed; 4xx messages are meant for users.
 * The full error is still written to the server log.
 */
function hideServerErrors(req, res, next) {
  if (process.env.NODE_ENV !== 'production') return next();
  const sendJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 500) {
      console.error(`${res.statusCode} ${req.method} ${req.originalUrl}:`, body);
      return sendJson({ error: 'Something went wrong on the server. Please try again.' });
    }
    return sendJson(body);
  };
  next();
}

module.exports = { hideServerErrors };
