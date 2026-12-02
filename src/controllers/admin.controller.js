'use strict';

const { createXlsx } = require('../utils/xlsx');
const { hashPassword, validatePassword, verifyPassword } = require('../auth/password');
const { parseCsv } = require('../utils/csv');

const USER_ROLES = new Set(['student', 'parent', 'faculty']);

function validDate(value) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validUserId(value) {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
}

async function getUserDeleteImpact(db, userId) {
  const [[counts]] = await db.execute(
    `SELECT
       (SELECT COUNT(*) FROM tbl_assessments WHERE assessment_created_by = ?) AS assessmentsCreated,
       (SELECT COUNT(*) FROM tbl_student_assessment_enrollments WHERE student_id = ?) AS studentEnrollments,
       (SELECT COUNT(*) FROM tbl_student_assessment_attempts a
          JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = a.enrollment_id
         WHERE e.student_id = ?) AS studentAttempts,
       (SELECT COUNT(*) FROM tbl_student_assessment_attempts a
          JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = a.enrollment_id
          JOIN tbl_assessments x ON x.assessment_id = e.assessment_id
         WHERE x.assessment_created_by = ?) AS attemptsInCreatedAssessments,
       (SELECT COUNT(*) FROM tbl_student_assessment_enrollments e
          JOIN tbl_assessments a ON a.assessment_id = e.assessment_id
         WHERE a.assessment_created_by = ?) AS enrollmentsInCreatedAssessments`,
    [userId, userId, userId, userId, userId]
  );
  return Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)]));
}

async function deleteUserRecords(connection, userId) {
  const impactedEnrollment = 'enr.student_id = ? OR enr.assessment_id IN (SELECT assessment_id FROM tbl_assessments WHERE assessment_created_by = ?)';
  const impactedParams = [userId, userId];
  await connection.execute(
    `DELETE ans FROM tbl_student_attempt_answers AS ans
     JOIN tbl_student_assessment_attempts AS att ON att.attempt_id = ans.attempt_id
     JOIN tbl_student_assessment_enrollments AS enr ON enr.enrollment_id = att.enrollment_id
     WHERE ${impactedEnrollment}`,
    impactedParams
  );
  await connection.execute(
    `DELETE ev FROM tbl_student_attempt_events AS ev
     JOIN tbl_student_assessment_attempts AS att ON att.attempt_id = ev.attempt_id
     JOIN tbl_student_assessment_enrollments AS enr ON enr.enrollment_id = att.enrollment_id
     WHERE ${impactedEnrollment}`,
    impactedParams
  );
  await connection.execute(
    `DELETE aq FROM tbl_student_attempt_questions AS aq
     JOIN tbl_student_assessment_attempts AS att ON att.attempt_id = aq.attempt_id
     JOIN tbl_student_assessment_enrollments AS enr ON enr.enrollment_id = att.enrollment_id
     WHERE ${impactedEnrollment}`,
    impactedParams
  );
  await connection.execute(
    `DELETE att FROM tbl_student_assessment_attempts AS att
     JOIN tbl_student_assessment_enrollments AS enr ON enr.enrollment_id = att.enrollment_id
     WHERE ${impactedEnrollment}`,
    impactedParams
  );
  await connection.execute(
    `DELETE enr FROM tbl_student_assessment_enrollments AS enr
     WHERE enr.student_id = ? OR enr.assessment_id IN
       (SELECT assessment_id FROM tbl_assessments WHERE assessment_created_by = ?)`,
    impactedParams
  );
  await connection.execute(
    `DELETE q FROM tbl_assessment_questions AS q
     JOIN tbl_assessment_sections AS s ON s.section_id = q.section_id
     JOIN tbl_assessments AS a ON a.assessment_id = s.assessment_id
     WHERE a.assessment_created_by = ?`,
    [userId]
  );
  await connection.execute(
    `DELETE s FROM tbl_assessment_sections AS s
     JOIN tbl_assessments AS a ON a.assessment_id = s.assessment_id
     WHERE a.assessment_created_by = ?`,
    [userId]
  );
  await connection.execute('DELETE FROM tbl_assessments WHERE assessment_created_by = ?', [userId]);
  await connection.execute('DELETE FROM tbl_users WHERE user_id = ?', [userId]);
}

const ACCOUNT_QUERY = `
  SELECT user_id AS accountId, user_firstname AS firstName,
    user_middlename AS middleName, user_lastname AS lastName,
    user_student_id AS studentId, DATE_FORMAT(user_birthday, '%Y-%m-%d') AS birthday,
    user_contact AS contact, user_email AS email,
    user_role AS role, user_datecreated AS createdAt
  FROM tbl_users`;

const USER_SORT_COLUMNS = Object.freeze({
  name: 'lastName',
  studentId: 'studentId',
  email: 'email',
  role: 'role',
  createdAt: 'createdAt'
});

function accountSearch(search) {
  if (!search) return { sql: '1 = 1', params: [] };
  const like = `%${search}%`;
  return {
    sql: `CONCAT_WS(' ', firstName, middleName, lastName) LIKE ?
      OR email LIKE ? OR COALESCE(studentId, '') LIKE ? OR role LIKE ?`,
    params: [like, like, like, like]
  };
}

function createAdminController(pool) {
  return {
    settings: async (req, res, next) => {
      try {
        res.set('Cache-Control', 'no-store');
        const [loginHistory] = await pool.execute(
          `SELECT logged_in_at AS loggedInAt, ip_address AS ipAddress, city, region, country, user_agent AS userAgent
           FROM tbl_admin_login_history WHERE admin_id = ? ORDER BY logged_in_at DESC LIMIT 30`,
          [req.session.user.id]
        );
        const feedback = req.session.adminSettingsFeedback || null;
        delete req.session.adminSettingsFeedback;
        const [[account]] = await pool.execute(
          `SELECT admin_firstname AS firstName, admin_middlename AS middleName,
            admin_lastname AS lastName, admin_contact AS contact, admin_email AS email
           FROM tbl_admins WHERE admin_id = ?`, [req.session.user.id]
        );
        res.render('pages/admin-settings', { title: 'Settings | Quick Quiz', user: req.session.user, account, csrfToken: req.session.csrfToken, loginHistory, feedback });
      } catch (error) { next(error); }
    },
    updateProfile: async (req, res, next) => {
      const body = req.body || {};
      const values = {
        firstName: typeof body.firstName === 'string' ? body.firstName.trim() : '',
        middleName: typeof body.middleName === 'string' ? body.middleName.trim() : '',
        lastName: typeof body.lastName === 'string' ? body.lastName.trim() : '',
        contact: typeof body.contact === 'string' ? body.contact.trim() : '',
        email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      };
      const errors = [];
      if (!values.firstName || values.firstName.length > 100) errors.push('First name is required and must be 100 characters or fewer.');
      if (values.middleName.length > 100) errors.push('Middle name must be 100 characters or fewer.');
      if (!values.lastName || values.lastName.length > 100) errors.push('Last name is required and must be 100 characters or fewer.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email) || values.email.length > 254) errors.push('Enter a valid email address.');
      if (values.contact.length > 30) errors.push('Contact must be 30 characters or fewer.');
      try {
        if (!errors.length) {
          await pool.execute('UPDATE tbl_admins SET admin_firstname = ?, admin_middlename = ?, admin_lastname = ?, admin_contact = ?, admin_email = ? WHERE admin_id = ?',
            [values.firstName, values.middleName || null, values.lastName, values.contact || null, values.email, req.session.user.id]);
          Object.assign(req.session.user, values);
          req.session.adminSettingsFeedback = { type: 'success', message: 'Your profile was updated.' };
        } else req.session.adminSettingsFeedback = { type: 'error', message: errors.join(' ') };
        res.redirect('/admin/settings');
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
          req.session.adminSettingsFeedback = { type: 'error', message: 'An account with that email address already exists.' };
          return res.redirect('/admin/settings');
        }
        next(error);
      }
    },
    changePassword: async (req, res, next) => {
      try {
        const body = req.body || {};
        const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const confirmation = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
        const [[account]] = await pool.execute('SELECT admin_password AS passwordHash FROM tbl_admins WHERE admin_id = ?', [req.session.user.id]);
        const errors = [];
        if (!account || !await verifyPassword(currentPassword, account.passwordHash)) errors.push('Your current password is incorrect.');
        errors.push(...validatePassword(password));
        if (password !== confirmation) errors.push('The passwords do not match.');
        if (errors.length) req.session.adminSettingsFeedback = { type: 'error', message: errors.join(' ') };
        else {
          await pool.execute('UPDATE tbl_admins SET admin_password = ?, admin_date_password_change = CURRENT_TIMESTAMP WHERE admin_id = ?', [await hashPassword(password), req.session.user.id]);
          req.session.adminSettingsFeedback = { type: 'success', message: 'Your password was changed.' };
        }
        res.redirect('/admin/settings');
      } catch (error) { next(error); }
    },
    dashboard: async (req, res, next) => {
      try {
        res.set('Cache-Control', 'no-store');
        const [[stats]] = await pool.query(`
          SELECT
            ((SELECT COUNT(*) FROM tbl_users WHERE user_role <> 'admin') + (SELECT COUNT(*) FROM tbl_admins)) AS totalUsers,
            (SELECT COUNT(*) FROM tbl_users WHERE user_role = 'student') AS totalStudents,
            (SELECT COUNT(*) FROM tbl_users WHERE user_role = 'faculty') AS totalFaculty,
            (SELECT COUNT(*) FROM tbl_users WHERE user_role = 'parent') AS totalParents,
            (SELECT COUNT(*) FROM tbl_assessments) AS totalAssessments,
            (SELECT COUNT(*) FROM tbl_assessments WHERE assessment_status = 'PUBLISHED') AS publishedAssessments,
            (SELECT COUNT(*) FROM tbl_student_assessment_attempts) AS totalAttempts
        `);
        const [recentUsers] = await pool.execute(`
          SELECT firstName, middleName, lastName, email, role, createdAt FROM (
            SELECT user_firstname AS firstName, user_middlename AS middleName,
              user_lastname AS lastName, user_email AS email, user_role AS role,
              user_datecreated AS createdAt
            FROM tbl_users WHERE user_role <> 'admin'
            UNION ALL
            SELECT admin_firstname, admin_middlename, admin_lastname,
              admin_email, 'admin', admin_datecreated
            FROM tbl_admins
          ) AS accounts
          ORDER BY createdAt DESC
          LIMIT 8
        `);
        const [recentAssessments] = await pool.execute(`
          SELECT a.assessment_name AS name, a.assessment_type AS type,
            a.assessment_status AS status, a.date_created AS createdAt,
            u.user_firstname AS facultyFirstName, u.user_lastname AS facultyLastName
          FROM tbl_assessments a
          LEFT JOIN tbl_users u ON u.user_id = a.assessment_created_by
          ORDER BY a.date_created DESC, a.assessment_id DESC
          LIMIT 8
        `);
        res.render('pages/admin-dashboard', {
          title: 'Admin dashboard | Quick Quiz',
          user: req.session.user,
          csrfToken: req.session.csrfToken,
          stats,
          recentUsers,
          recentAssessments
        });
      } catch (error) { next(error); }
    },
    users: async (req, res, next) => {
      try {
        res.set('Cache-Control', 'no-store');
        const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
        const requestedPage = Number.parseInt(req.query.page, 10);
        const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
        const sort = Object.hasOwn(USER_SORT_COLUMNS, req.query.sort) ? req.query.sort : 'name';
        const direction = req.query.dir === 'desc' ? 'DESC' : 'ASC';
        const filter = accountSearch(search);
        const [[{ total }]] = await pool.execute(
          `SELECT COUNT(*) AS total FROM (${ACCOUNT_QUERY}) AS accounts WHERE ${filter.sql}`,
          filter.params
        );
        const pageSize = 10;
        const totalRecords = Number(total);
        const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
        const currentPage = Math.min(page, totalPages);
        const offset = (currentPage - 1) * pageSize;
        const [users] = await pool.execute(
          `SELECT accountId, firstName, middleName, lastName, studentId,
            birthday, contact, email, role, createdAt
           FROM (${ACCOUNT_QUERY}) AS accounts
           WHERE ${filter.sql}
           ORDER BY ${USER_SORT_COLUMNS[sort]} ${direction}, lastName ASC, firstName ASC, accountId ASC
           LIMIT ? OFFSET ?`,
          [...filter.params, pageSize, offset]
        );
        const createFeedback = req.session.adminUserCreateFeedback || null;
        delete req.session.adminUserCreateFeedback;
        const actionFeedback = req.session.adminUserActionFeedback || null;
        delete req.session.adminUserActionFeedback;
        res.render('pages/admin-users', {
          title: 'Users | Quick Quiz',
          user: req.session.user,
          csrfToken: req.session.csrfToken,
          users,
          search,
          sort,
          direction: direction.toLowerCase(),
          currentPage,
          totalPages,
          totalRecords,
          pageSize,
          createFeedback,
          actionFeedback
        });
      } catch (error) { next(error); }
    },
    editUser: async (req, res, next) => {
      const userId = req.params.userId;
      if (!validUserId(userId)) return res.status(400).send('Invalid user id.');
      const body = req.body || {};
      const values = {
        firstName: typeof body.firstName === 'string' ? body.firstName.trim() : '',
        middleName: typeof body.middleName === 'string' ? body.middleName.trim() : '',
        lastName: typeof body.lastName === 'string' ? body.lastName.trim() : '',
        birthday: typeof body.birthday === 'string' ? body.birthday.trim() : '',
        contact: typeof body.contact === 'string' ? body.contact.trim() : '',
        role: typeof body.role === 'string' ? body.role.trim().toLowerCase() : '',
        studentId: typeof body.studentId === 'string' ? body.studentId.trim().toUpperCase() : '',
        email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      };
      const errors = [];
      if (!values.firstName || values.firstName.length > 100) errors.push('First name is required and must be 100 characters or fewer.');
      if (values.middleName.length > 100) errors.push('Middle name must be 100 characters or fewer.');
      if (!values.lastName || values.lastName.length > 100) errors.push('Last name is required and must be 100 characters or fewer.');
      if (!USER_ROLES.has(values.role)) errors.push('Select a valid role.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email) || values.email.length > 254) errors.push('Enter a valid email address.');
      if (values.role === 'student' && !/^\d{4}-\d{4}-[A-Z]$/.test(values.studentId)) errors.push('Student ID must match YYYY-NNNN-X, for example 2023-0187-H.');
      if (!validDate(values.birthday)) errors.push('Enter a valid birthday.');
      if (values.contact.length > 30) errors.push('Contact must be 30 characters or fewer.');
      if (errors.length) {
        req.session.adminUserActionFeedback = { type: 'edit-error', userId, errors, values };
        return res.redirect('/user_page');
      }

      let connection;
      try {
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [[currentUser]] = await connection.execute(
          'SELECT user_id, user_role FROM tbl_users WHERE user_id = ? FOR UPDATE', [userId]
        );
        if (!currentUser) {
          await connection.rollback();
          req.session.adminUserActionFeedback = { type: 'notice', message: 'That user account no longer exists.', isError: true };
          return res.redirect('/user_page');
        }
        if (currentUser.user_role !== values.role) {
          const impact = await getUserDeleteImpact(connection, userId);
          if (impact.assessmentsCreated || impact.studentEnrollments) {
            await connection.rollback();
            req.session.adminUserActionFeedback = {
              type: 'edit-error', userId, values,
              errors: ['The role cannot be changed while this account has assessments or student enrollments.']
            };
            return res.redirect('/user_page');
          }
        }
        await connection.execute(
          `UPDATE tbl_users SET user_student_id = ?, user_firstname = ?, user_middlename = ?,
             user_lastname = ?, user_birthday = ?, user_contact = ?, user_role = ?, user_email = ?
           WHERE user_id = ?`,
          [values.role === 'student' ? values.studentId : null, values.firstName,
            values.middleName || null, values.lastName, values.birthday || null,
            values.contact || null, values.role, values.email, userId]
        );
        await connection.commit();
        req.session.adminUserActionFeedback = { type: 'notice', message: 'User information updated.' };
        res.redirect('/user_page');
      } catch (error) {
        if (connection) await connection.rollback().catch(() => {});
        if (error.code === 'ER_DUP_ENTRY') {
          req.session.adminUserActionFeedback = {
            type: 'edit-error', userId, values,
            errors: ['An account with that email address already exists.']
          };
          return res.redirect('/user_page');
        }
        next(error);
      } finally {
        connection?.release();
      }
    },
    resetUserPassword: async (req, res, next) => {
      const userId = req.params.userId;
      if (!validUserId(userId)) return res.status(400).send('Invalid user id.');
      const defaultPassword = process.env.DEFAULT_PASS || '';
      if (validatePassword(defaultPassword).length) {
        req.session.adminUserActionFeedback = {
          type: 'notice', isError: true,
          message: 'DEFAULT_PASS is missing or does not meet the password requirements. No password was reset.'
        };
        return res.redirect('/user_page');
      }
      try {
        const passwordHash = await hashPassword(defaultPassword);
        const [result] = await pool.execute(
          'UPDATE tbl_users SET user_password = ?, user_date_password_change = NULL WHERE user_id = ?',
          [passwordHash, userId]
        );
        req.session.adminUserActionFeedback = result.affectedRows
          ? { type: 'notice', message: 'Password reset to DEFAULT_PASS. The user must change it at next sign-in.' }
          : { type: 'notice', isError: true, message: 'That user account no longer exists.' };
        res.redirect('/user_page');
      } catch (error) { next(error); }
    },
    deleteUser: async (req, res, next) => {
      const userId = req.params.userId;
      if (!validUserId(userId)) return res.status(400).send('Invalid user id.');
      const forceDelete = req.body.forceDelete === '1';
      if (forceDelete && req.body.confirmForceDelete !== 'yes') {
        req.session.adminUserActionFeedback = {
          type: 'notice', isError: true,
          message: 'Confirm the permanent deletion before removing linked records.'
        };
        return res.redirect('/user_page');
      }
      let connection;
      try {
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [[user]] = await connection.execute(
          'SELECT user_id, user_firstname, user_middlename, user_lastname FROM tbl_users WHERE user_id = ? FOR UPDATE',
          [userId]
        );
        if (!user) {
          await connection.rollback();
          req.session.adminUserActionFeedback = { type: 'notice', isError: true, message: 'That user account no longer exists.' };
          return res.redirect('/user_page');
        }
        const impact = await getUserDeleteImpact(connection, userId);
        const hasRecords = impact.assessmentsCreated > 0 || impact.studentEnrollments > 0;
        if (hasRecords && !forceDelete) {
          await connection.rollback();
          req.session.adminUserActionFeedback = {
            type: 'force-delete-confirm', userId,
            name: [user.user_lastname, `${user.user_firstname}${user.user_middlename ? ` ${user.user_middlename}` : ''}`].join(', '),
            impact
          };
          return res.redirect('/user_page');
        }
        if (forceDelete) await deleteUserRecords(connection, userId);
        else await connection.execute('DELETE FROM tbl_users WHERE user_id = ?', [userId]);
        await connection.commit();
        req.session.adminUserActionFeedback = { type: 'notice', message: 'User account deleted.' };
        res.redirect('/user_page');
      } catch (error) {
        if (connection) await connection.rollback().catch(() => {});
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
          req.session.adminUserActionFeedback = {
            type: 'notice', isError: true,
            message: 'Related records prevent deletion. No data was deleted.'
          };
          return res.redirect('/user_page');
        }
        next(error);
      } finally {
        connection?.release();
      }
    },
    createUser: async (req, res, next) => {
      const body = req.body || {};
      const values = {
        firstName: typeof body.firstName === 'string' ? body.firstName.trim() : '',
        middleName: typeof body.middleName === 'string' ? body.middleName.trim() : '',
        lastName: typeof body.lastName === 'string' ? body.lastName.trim() : '',
        birthday: typeof body.birthday === 'string' ? body.birthday.trim() : '',
        contact: typeof body.contact === 'string' ? body.contact.trim() : '',
        role: typeof body.role === 'string' ? body.role.trim().toLowerCase() : '',
        studentId: typeof body.studentId === 'string' ? body.studentId.trim().toUpperCase() : '',
        email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      };
      const errors = [];
      if (!values.firstName || values.firstName.length > 100) errors.push('First name is required and must be 100 characters or fewer.');
      if (values.middleName.length > 100) errors.push('Middle name must be 100 characters or fewer.');
      if (!values.lastName || values.lastName.length > 100) errors.push('Last name is required and must be 100 characters or fewer.');
      if (!USER_ROLES.has(values.role)) errors.push('Select a valid role.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email) || values.email.length > 254) errors.push('Enter a valid email address.');
      if (values.role === 'student' && !/^\d{4}-\d{4}-[A-Z]$/.test(values.studentId)) errors.push('Student ID must match YYYY-NNNN-X, for example 2023-0187-H.');
      if (!validDate(values.birthday)) errors.push('Enter a valid birthday.');
      if (values.contact.length > 30) errors.push('Contact must be 30 characters or fewer.');

      if (errors.length) {
        req.session.adminUserCreateFeedback = { errors, values };
        return res.redirect('/user_page');
      }

      try {
        const temporaryPassword = process.env.DEFAULT_PASS;
        if (validatePassword(temporaryPassword || '').length) {
          req.session.adminUserCreateFeedback = {
            errors: ['The configured DEFAULT_PASS is missing or does not meet the password requirements. No account was created.'],
            values
          };
          return res.redirect('/user_page');
        }
        const passwordHash = await hashPassword(temporaryPassword);
        await pool.execute(
          `INSERT INTO tbl_users
            (user_student_id, user_firstname, user_middlename, user_lastname,
             user_birthday, user_contact, user_role, user_email, user_password)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [values.role === 'student' ? values.studentId : null, values.firstName,
            values.middleName || null, values.lastName, values.birthday || null,
            values.contact || null, values.role, values.email, passwordHash]
        );
        req.session.adminUserCreateFeedback = {
          created: { firstName: values.firstName, lastName: values.lastName, email: values.email, temporaryPassword }
        };
        res.redirect('/user_page');
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
          req.session.adminUserCreateFeedback = {
            errors: ['An account with that email address already exists.'],
            values
          };
          return res.redirect('/user_page');
        }
        next(error);
      }
    },
    importUsersCsv: async (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      let records;
      try {
        records = parseCsv(req.body);
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
      if (records.length < 2) return res.status(400).json({ error: 'The CSV has a header row but no user records.' });
      if (records.slice(1).filter((row) => row.some((cell) => cell.trim())).length > 200) {
        return res.status(400).json({ error: 'Import up to 200 user records per CSV file.' });
      }

      const normalizeHeader = (header) => header.trim().toLowerCase().replace(/[\s_-]/g, '');
      const headers = records[0].map(normalizeHeader);
      const allowedHeaders = new Set(['firstname', 'middlename', 'lastname', 'email', 'role', 'studentid', 'birthday', 'contact']);
      const requiredHeaders = ['firstname', 'lastname', 'email', 'role'];
      if (headers.some((header) => !header || !allowedHeaders.has(header))) {
        return res.status(400).json({ error: 'The CSV contains an empty or unsupported column header.' });
      }
      if (new Set(headers).size !== headers.length) return res.status(400).json({ error: 'The CSV contains duplicate column headers.' });
      const missingHeaders = requiredHeaders.filter((header) => !headers.includes(header));
      if (missingHeaders.length) return res.status(400).json({ error: `Required columns are missing: ${missingHeaders.join(', ')}.` });

      const headerIndex = Object.fromEntries(headers.map((header, index) => [header, index]));
      const errors = [];
      const importedRows = [];
      const seenEmails = new Set();
      let duplicateCsvRows = 0;
      for (let rowIndex = 1; rowIndex < records.length; rowIndex += 1) {
        const cells = records[rowIndex];
        if (cells.every((cell) => !cell.trim())) continue;
        const rowNumber = rowIndex + 1;
        if (cells.length !== headers.length) {
          errors.push(`Row ${rowNumber}: expected ${headers.length} columns, found ${cells.length}.`);
          continue;
        }
        const value = (name) => headerIndex[name] === undefined ? '' : cells[headerIndex[name]].trim();
        const user = {
          firstName: value('firstname'), middleName: value('middlename'), lastName: value('lastname'),
          email: value('email').toLowerCase(), role: value('role').toLowerCase(),
          studentId: value('studentid').toUpperCase(), birthday: value('birthday'), contact: value('contact')
        };
        const rowErrors = [];
        if (!user.firstName || user.firstName.length > 100) rowErrors.push('firstName is required (maximum 100 characters)');
        if (user.middleName.length > 100) rowErrors.push('middleName must be 100 characters or fewer');
        if (!user.lastName || user.lastName.length > 100) rowErrors.push('lastName is required (maximum 100 characters)');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email) || user.email.length > 254) rowErrors.push('email is invalid');
        if (!USER_ROLES.has(user.role)) rowErrors.push('role must be student, parent, or faculty');
        if (user.role === 'student' && !/^\d{4}-\d{4}-[A-Z]$/.test(user.studentId)) rowErrors.push('studentId is required for students and must match YYYY-NNNN-X');
        if (!validDate(user.birthday)) rowErrors.push('birthday must be a valid YYYY-MM-DD date');
        if (user.contact.length > 30) rowErrors.push('contact must be 30 characters or fewer');
        if (!rowErrors.length && seenEmails.has(user.email)) { duplicateCsvRows += 1; continue; }
        if (rowErrors.length) errors.push(`Row ${rowNumber}: ${rowErrors.join('; ')}.`);
        else { seenEmails.add(user.email); importedRows.push(user); }
        if (errors.length >= 25) break;
      }
      if (errors.length) return res.status(400).json({ error: 'Fix the CSV rows below and try again.', errors });
      if (!importedRows.length) return res.json({ imported: 0, skipped: duplicateCsvRows, message: 'No new user records were found.' });

      const defaultPassword = process.env.DEFAULT_PASS || '';
      if (validatePassword(defaultPassword).length) {
        return res.status(503).json({ error: 'DEFAULT_PASS is missing or does not meet the password requirements. No accounts were imported.' });
      }

      try {
        const emails = importedRows.map((user) => user.email);
        const placeholders = emails.map(() => '?').join(',');
        const [existingUsers] = await pool.execute(
          `SELECT user_email FROM tbl_users WHERE user_email IN (${placeholders})`, emails
        );
        const existingEmails = new Set(existingUsers.map((user) => user.user_email.toLowerCase()));
        const rowsToInsert = importedRows.filter((user) => !existingEmails.has(user.email));
        const skipped = duplicateCsvRows + importedRows.length - rowsToInsert.length;
        if (!rowsToInsert.length) return res.json({ imported: 0, skipped, message: 'All records were skipped because their email addresses already exist.' });

        const preparedRows = [];
        for (let index = 0; index < rowsToInsert.length; index += 4) {
          const batch = await Promise.all(rowsToInsert.slice(index, index + 4).map(async (user) => ({
            user,
            passwordHash: await hashPassword(defaultPassword)
          })));
          preparedRows.push(...batch);
        }

        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          for (const { user, passwordHash } of preparedRows) {
            await connection.execute(
              `INSERT INTO tbl_users
                (user_student_id, user_firstname, user_middlename, user_lastname,
                 user_birthday, user_contact, user_role, user_email, user_password)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [user.role === 'student' ? user.studentId : null, user.firstName,
                user.middleName || null, user.lastName, user.birthday || null,
                user.contact || null, user.role, user.email, passwordHash]
            );
          }
          await connection.commit();
        } catch (error) {
          await connection.rollback();
          if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'An account with one of these email addresses was created during import. No accounts were imported; retry the CSV.' });
          }
          throw error;
        } finally {
          connection.release();
        }
        res.json({ imported: preparedRows.length, skipped, message: 'Imported accounts must change DEFAULT_PASS at first sign-in.' });
      } catch (error) { next(error); }
    },
    exportUsers: async (req, res, next) => {
      try {
        const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
        const sort = Object.hasOwn(USER_SORT_COLUMNS, req.query.sort) ? req.query.sort : 'name';
        const direction = req.query.dir === 'desc' ? 'DESC' : 'ASC';
        const filter = accountSearch(search);
        const [accounts] = await pool.execute(
          `SELECT accountId, firstName, middleName, lastName, studentId,
            email, role, createdAt
           FROM (${ACCOUNT_QUERY}) AS accounts
           WHERE ${filter.sql}
           ORDER BY ${USER_SORT_COLUMNS[sort]} ${direction}, lastName ASC, firstName ASC, accountId ASC`,
          filter.params
        );
        const rows = accounts.map((account) => [
          [account.firstName, account.middleName, account.lastName].filter(Boolean).join(' '),
          account.studentId || '',
          account.email,
          account.role === 'admin' ? 'Administrator' : account.role,
          account.createdAt ? new Date(account.createdAt).toISOString().replace('T', ' ').slice(0, 19) : ''
        ]);
        const workbook = createXlsx(['Full name', 'Student ID', 'Email', 'Role', 'Date created'], rows);
        const filename = `quick-quiz-users-${new Date().toISOString().slice(0, 10)}.xlsx`;
        res.set({
          'Cache-Control': 'no-store',
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${filename}"`
        });
        res.send(workbook);
      } catch (error) { next(error); }
    }
  };
}

module.exports = { createAdminController };
