'use strict';
const { z } = require('zod');

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_BASE_URL: z.string().url().default('http://localhost:3000'),
  TRUST_PROXY: z.string().default('0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string(),
  DB_NAME: z.string().regex(/^[A-Za-z0-9_]+$/),
  DB_SSL: z.enum(['true', 'false']).default('false'),
  SESSION_SECRET: z.string().min(32)
});

function loadEnvironment(source = process.env) {
  const parsed = environmentSchema.safeParse(source);
  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${message}`);
  }
  const config = parsed.data;
  if (config.NODE_ENV === 'production' && new URL(config.APP_BASE_URL).protocol !== 'https:') {
    throw new Error('Invalid environment configuration: APP_BASE_URL must use HTTPS in production');
  }
  if (!/^(0|[1-9]\d*)$/.test(config.TRUST_PROXY)) {
    throw new Error('Invalid environment configuration: TRUST_PROXY must be a non-negative hop count');
  }
  return Object.freeze({ ...config, TRUST_PROXY: Number(config.TRUST_PROXY), DB_SSL: config.DB_SSL === 'true' });
}

module.exports = { loadEnvironment };
