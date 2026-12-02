'use strict';
const { randomBytes, scrypt: scryptCallback, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(scryptCallback);

function validatePassword(password) {
  const problems = [];
  if (typeof password !== 'string' || password.length < 12) problems.push('Use at least 12 characters.');
  if (typeof password !== 'string' || password.length > 128) problems.push('Use no more than 128 characters.');
  if (typeof password !== 'string' || !/[a-z]/.test(password)) problems.push('Add a lowercase letter.');
  if (typeof password !== 'string' || !/[A-Z]/.test(password)) problems.push('Add an uppercase letter.');
  if (typeof password !== 'string' || !/\d/.test(password)) problems.push('Add a number.');
  if (typeof password !== 'string' || !/[^A-Za-z0-9]/.test(password)) problems.push('Add a symbol.');
  return problems;
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

async function verifyPassword(password, encoded) {
  if (typeof encoded !== 'string') return false;
  const [algorithm, saltHex, hashHex] = encoded.split('$');
  if (algorithm !== 'scrypt' || !/^[a-f0-9]{32}$/.test(saltHex || '') || !/^[a-f0-9]{128}$/.test(hashHex || '')) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return timingSafeEqual(actual, expected);
}

module.exports = { hashPassword, validatePassword, verifyPassword };
