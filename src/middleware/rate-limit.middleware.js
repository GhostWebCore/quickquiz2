'use strict';
const { rateLimit } = require('express-rate-limit');
const publicLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, message: 'Too many requests. Please try again later.' });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, message: 'Too many sign-in attempts. Please wait 15 minutes and try again.' });
module.exports = { publicLimiter, loginLimiter };
