'use strict';
require('dotenv').config({ quiet: true });
const { stdout } = require('node:process');
const { loadEnvironment } = require('../src/config/environment');
const { createDatabasePool } = require('../src/database/pool');
const { hashPassword, validatePassword } = require('../src/auth/password');
const users = require('../database/seeds/users.seed');

async function main() {
  const config = loadEnvironment();
  if (config.NODE_ENV === 'production') throw new Error('Demo users are disabled in production.');
  const defaultPassword = process.env.DEFAULT_PASS;
  if (validatePassword(defaultPassword).length) {
    throw new Error('Set DEFAULT_PASS in .env. It must be 12–128 characters and include lowercase, uppercase, a number, and a symbol.');
  }
  const pool = await createDatabasePool(config);
  const created = [];
  try {
    for (const user of users) {
      const passwordHash = await hashPassword(defaultPassword);
      const [result] = await pool.execute(
        `INSERT IGNORE INTO tbl_users
          (user_student_id, user_firstname, user_middlename, user_lastname, user_birthday, user_contact, user_role, user_email, user_password)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [user.role === 'student' ? user.student_id : null, user.firstName, user.middleName, user.lastName, user.birthday, user.contact, user.role, user.email, passwordHash]
      );
      if (result.affectedRows === 1) created.push({ email: user.email, role: user.role });
    }
  } finally {
    await pool.end();
  }

  if (!created.length) {
    stdout.write(`All ${users.length} seed accounts already exist; no changes made.\n`);
    return;
  }
  stdout.write('Created seed accounts using DEFAULT_PASS. Every account must change its password at first login.\n');
  stdout.write(`Created ${created.length} of ${users.length} seed accounts.\n`);
}

main().catch((error) => {
  console.error(`Could not seed sample users: ${error.message}`);
  process.exitCode = 1;
});
