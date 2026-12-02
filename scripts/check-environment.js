'use strict';
require('dotenv').config({ quiet: true });
const { loadEnvironment } = require('../src/config/environment');
try {
  const config = loadEnvironment();
  process.stdout.write(`Configuration valid for ${config.NODE_ENV}; port ${config.PORT}.\n`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
