'use strict';
require('dotenv').config({ quiet: true });
const { randomBytes } = require('node:crypto');
const { createInterface } = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const { loadEnvironment } = require('../src/config/environment');
const { createDatabasePool } = require('../src/database/pool');
const { hashPassword } = require('../src/auth/password');

async function promptAdmin() {
  const readline = createInterface({ input: stdin, output: stdout });
  try {
    const firstName = (await readline.question('First name: ')).trim();
    const middleName = (await readline.question('Middle name (optional): ')).trim();
    const lastName = (await readline.question('Last name: ')).trim();
    const email = (await readline.question('Administrator email: ')).trim().toLowerCase();
    const contact = (await readline.question('Contact (optional): ')).trim();
    if (!firstName || !lastName || firstName.length > 100 || lastName.length > 100 || middleName.length > 100) {
      throw new Error('Enter valid first and last names (100 characters maximum).');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error('Enter a valid email address.');
    if (contact.length > 30) throw new Error('Contact must be 30 characters or fewer.');
    return { firstName, middleName: middleName || null, lastName, email, contact: contact || null };
  } finally {
    readline.close();
  }
}

async function main() {
  const config = loadEnvironment();
  const admin = await promptAdmin();
  const temporaryPassword = `${randomBytes(18).toString('base64url')}Aa1!`;
  const passwordHash = await hashPassword(temporaryPassword);
  const pool = await createDatabasePool(config);
  try {
    await pool.execute(
      `INSERT INTO tbl_admins
        (admin_firstname, admin_middlename, admin_lastname, admin_contact, admin_email, admin_password)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [admin.firstName, admin.middleName, admin.lastName, admin.contact, admin.email, passwordHash]
    );
  } finally {
    await pool.end();
  }
  stdout.write(`\nCreated administrator account for ${admin.email}.\nTemporary password (shown once): ${temporaryPassword}\nThe administrator must change it at first sign-in.\n`);
}

main().catch((error) => {
  console.error(`Could not create administrator: ${error.code === 'ER_DUP_ENTRY' ? 'that email address already has an administrator account.' : error.message}`);
  process.exitCode = 1;
});
