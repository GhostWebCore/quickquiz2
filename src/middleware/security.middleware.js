'use strict';
function requestId(req, res, next) {
  const { randomUUID } = require('node:crypto');
  req.id = randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}
module.exports = { requestId };
