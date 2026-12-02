'use strict';
const session = require('express-session');
const MySQLStoreFactory = require('express-mysql-session');
const MySQLStore = MySQLStoreFactory(session);

function createSessionStore(config) {
  const store = new MySQLStore({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    ssl: config.DB_SSL ? {} : undefined,
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: 15 * 60 * 1000,
    createDatabaseTable: true,
    schema: { tableName: 'user_sessions' },
    charset: 'utf8mb4'
  });
  return { middleware: session({
    name: 'quickquiz.sid',
    secret: config.SESSION_SECRET,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: config.NODE_ENV === 'production', path: '/' }
  }), store };
}

function storeReady(store) {
  return store.onReady();
}

function clearStore(store) {
  return new Promise((resolve, reject) => store.clear((error) => error ? reject(error) : resolve()));
}

function closeStore(store) {
  return new Promise((resolve) => store.close(() => resolve()));
}

module.exports = { createSessionStore, storeReady, clearStore, closeStore };
