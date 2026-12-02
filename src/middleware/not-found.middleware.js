'use strict';
function notFound(req, res) {
  res.status(404).type('text/plain').send('Page not found.');
}
module.exports = { notFound };
