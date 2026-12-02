'use strict';
require('dotenv').config({ quiet: true });
const { randomBytes } = require('node:crypto');
const { createInterface } = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const { loadEnvironment } = require('../src/config/environment');
const { createDatabasePool } = require('../src/database/pool');
const { hashPassword } = require('../src/auth/password');

async function promptUser() {
  const readline = createInterface({ input: stdin, output: stdout });
  try {
    const firstName = (await readline.question('First name: ')).trim();
    const middleName = (await readline.question('Middle name (optional): ')).trim();
    const lastName = (await readline.question('Last name: ')).trim();
    const birthday = (await readline.question('Birthday YYYY-MM-DD (optional): ')).trim();
    const contact = (await readline.question('Contact (optional): ')).trim();
    const role = (await readline.question('Role (student, parent, faculty): ')).trim().toLowerCase();
    const studentId = role === 'student' ? (await readline.question('Student ID (YYYY-NNNN-X): ')).trim().toUpperCase() : null;
    const email = (await readline.question('Email: ')).trim().toLowerCase();
    if (!firstName || !lastName || !['student', 'parent', 'faculty'].includes(role) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Enter a first and last name, a valid role, and a valid email address.');
    }
    const birthdayDate = birthday && new Date(`${birthday}T00:00:00Z`);
    if (birthday && (!/^\d{4}-\d{2}-\d{2}$/.test(birthday) || Number.isNaN(birthdayDate.valueOf()) || birthdayDate.toISOString().slice(0, 10) !== birthday)) {
      throw new Error('Birthday must be a valid date in YYYY-MM-DD format.');
    }
    if (contact.length > 30) throw new Error('Contact must be 30 characters or fewer.');
    if (role === 'student' && !/^\d{4}-\d{4}-[A-Z]$/.test(studentId)) throw new Error('Student ID must use the format YYYY-NNNN-X, for example 2023-0187-H.');
    return { firstName, middleName: middleName || null, lastName, birthday: birthday || null, contact: contact || null, role, studentId, email };
  } finally {
    readline.close();
  }
}

async function main() {
  const config = loadEnvironment();
  const user = await promptUser();
  const temporaryPassword = `${randomBytes(18).toString('base64url')}Aa1!`;
  const passwordHash = await hashPassword(temporaryPassword);
  const pool = await createDatabasePool(config);
  try {
    await pool.execute(
      `INSERT INTO tbl_users
        (user_student_id, user_firstname, user_middlename, user_lastname, user_birthday, user_contact, user_role, user_email, user_password)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [user.studentId, user.firstName, user.middleName, user.lastName, user.birthday, user.contact, user.role, user.email, passwordHash]
    );
  } finally {
    await pool.end();
  }
  stdout.write(`\nCreated ${user.role} account for ${user.email}.\nTemporary password (shown once): ${temporaryPassword}\nThe user must change it at first sign-in.\n`);
}

main().catch((error) => {
  console.error(`Could not create user: ${error.code === 'ER_DUP_ENTRY' ? 'that email address already has an account.' : error.message}`);
  process.exitCode = 1;
});
