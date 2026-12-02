'use strict';
function errorHandler(logger, production) {
  return (err, req, res, _next) => {
    const errorCode = typeof err.code === 'string' ? err.code : 'UNSPECIFIED';
    const errorMessage = typeof err.message === 'string' ? err.message : 'Unknown error';
    logger.error({ err, requestId: req.id, errorCode, method: req.method, path: req.path }, `Request failed (${errorCode}): ${errorMessage}`);
    if (res.headersSent) return;
    if (err.code === 'ER_ROW_IS_REFERENCED_1' || err.code === 'ER_ROW_IS_REFERENCED_2') {
      const message = 'This record still has related records and cannot be deleted.';
      if (req.path.startsWith('/api/')) return res.status(409).json({ error: message });
      return res.status(409).type('text/plain').send(message);
    }
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
    const message = status >= 500 || production ? 'We could not complete your request. Please try again later.' : 'The request could not be completed.';
    res.status(status).type('text/plain').send(message);
  };
}
module.exports = { errorHandler };
