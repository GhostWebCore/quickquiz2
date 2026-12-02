'use strict';
const mysql = require('mysql2/promise');

async function createDatabasePool(config) {
  const identifier = `\`${config.DB_NAME}\``;
  const setupConnection = await mysql.createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    ssl: config.DB_SSL ? {} : undefined
  });
  try {
    await setupConnection.query(`CREATE DATABASE IF NOT EXISTS ${identifier} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } finally {
    await setupConnection.end();
  }
  const pool = mysql.createPool({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    ssl: config.DB_SSL ? {} : undefined,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    charset: 'utf8mb4'
  });
  try {
    await runMigrations(pool);
    return pool;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

async function runMigrations(pool) {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    migration_name VARCHAR(255) NOT NULL PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`);
  const directory = path.join(__dirname, '..', '..', 'database', 'migrations');
  const migrationNames = (await fs.readdir(directory)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort();
  await reconcileMigrationHistory(pool, migrationNames);
  for (const migrationName of migrationNames) {
    const [rows] = await pool.execute('SELECT migration_name FROM schema_migrations WHERE migration_name = ?', [migrationName]);
    if (rows.length) continue;
    if (migrationName === '016_add_student_id_to_users.sql') {
      const [[column]] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_users' AND COLUMN_NAME = 'user_student_id'"
      );
      const [[index]] = await pool.execute(
        "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_users' AND INDEX_NAME = 'idx_tbl_users_student_id'"
      );
      if (column && index) {
        await pool.query("UPDATE tbl_users SET user_student_id = NULL WHERE user_role <> 'student'");
        await pool.execute('INSERT IGNORE INTO schema_migrations (migration_name) VALUES (?)', [migrationName]);
        continue;
      }
    }
    const sql = await fs.readFile(path.join(directory, migrationName), 'utf8');
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      for (const statement of sql.split(';').map((part) => part.trim()).filter(Boolean)) await connection.query(statement);
      if (migrationName === '020_create_user_login_history.sql') {
        for (const column of ['city', 'region', 'country']) {
          const [[existing]] = await connection.execute(
            `SELECT COLUMN_NAME FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_admin_login_history' AND COLUMN_NAME = ?`,
            [column]
          );
          if (!existing) await connection.query(`ALTER TABLE tbl_admin_login_history ADD COLUMN ${column} VARCHAR(100) NULL`);
        }
      }
      await connection.execute('INSERT INTO schema_migrations (migration_name) VALUES (?)', [migrationName]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

async function reconcileMigrationHistory(pool, migrationNames) {
  const latestKnownMigration = '015_add_results_release.sql';
  const latestIndex = migrationNames.indexOf(latestKnownMigration);
  if (latestIndex < 0) return;

  const requiredColumns = {
    tbl_users: ['user_id', 'user_firstname', 'user_lastname', 'user_email', 'user_password', 'user_role'],
    tbl_assessments: ['assessment_id', 'assessment_code', 'assessment_created_by', 'assessment_name', 'assessment_type', 'assessment_date', 'assessment_end_date', 'assessment_time_start', 'assessment_timer', 'assessment_time_end', 'assessment_published_at', 'assessment_status', 'assessment_shuffle_questions', 'date_created'],
    tbl_assessment_sections: ['section_id', 'assessment_id', 'section_title', 'section_description', 'section_order'],
    tbl_assessment_questions: ['question_id', 'section_id', 'question_text', 'question_type', 'question_points', 'question_options', 'answer_key', 'question_order'],
    tbl_student_assessment_enrollments: ['enrollment_id', 'assessment_id', 'student_id', 'enrollment_status'],
    tbl_student_assessment_attempts: ['attempt_id', 'enrollment_id', 'attempt_status', 'deadline_at', 'attempt_token', 'submitted_at', 'score_earned', 'score_possible', 'results_released_at'],
    tbl_student_attempt_questions: ['attempt_id', 'question_id', 'display_order'],
    tbl_student_attempt_answers: ['attempt_id', 'question_id', 'answer_text'],
    tbl_student_attempt_events: ['event_id', 'attempt_id', 'event_type', 'observed_at']
  };

  for (const [table, columns] of Object.entries(requiredColumns)) {
    const placeholders = columns.map(() => '?').join(', ');
    const [rows] = await pool.execute(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME IN (${placeholders})`,
      [table, ...columns]
    );
    if (rows.length !== columns.length) return;
  }

  const [[statusColumn]] = await pool.execute(
    "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_assessments' AND COLUMN_NAME = 'assessment_status'"
  );
  if (!statusColumn?.COLUMN_TYPE?.includes("'DONE'")) return;

  const [[foreignKeys]] = await pool.execute(
    "SELECT COUNT(*) AS total FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND DELETE_RULE = 'RESTRICT' AND UPDATE_RULE = 'CASCADE'"
  );
  if (Number(foreignKeys.total) < 10) return;

  for (const migrationName of migrationNames.slice(0, latestIndex + 1)) {
    await pool.execute('INSERT IGNORE INTO schema_migrations (migration_name) VALUES (?)', [migrationName]);
  }
}

module.exports = { createDatabasePool };
