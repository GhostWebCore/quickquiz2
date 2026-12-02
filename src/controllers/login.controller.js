'use strict';
const { randomBytes } = require('node:crypto');
const { hashPassword, validatePassword, verifyPassword } = require('../auth/password');
const { rolePath } = require('../middleware/auth.middleware');
const { lookupIpLocation } = require('../utils/ip-location');
const dummyPasswordHash = hashPassword('QuickQuiz-invalid-account-constant-1!');

function csrfToken() {
  return randomBytes(32).toString('hex');
}

function saveSession(req) {
  return new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
}

function destroySession(req) {
  return new Promise((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
}

function createLoginController(pool) {
  return {
    show: (req, res) => {
      if (req.session.user) return res.redirect(req.session.mustChangePassword ? '/change-password' : rolePath(req.session.user.role));
      req.session.csrfToken ||= csrfToken();
      res.set('Cache-Control', 'no-store');
      res.render('pages/login', { title: 'Sign in | Quick Quiz', csrfToken: req.session.csrfToken, expired: req.query.expired === '1', error: null });
    },
    submit: async (req, res, next) => {
      try {
        res.set('Cache-Control', 'no-store');
        const body = req.body || {};
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        if (!email || !password || email.length > 254 || password.length > 128) {
          return res.status(400).render('pages/login', { title: 'Sign in | Quick Quiz', csrfToken: req.session.csrfToken, expired: false, error: 'Enter a valid email address and password.' });
        }
        const [rows] = await pool.execute(
          'SELECT user_id, user_firstname, user_middlename, user_lastname, user_contact, user_email, user_role, user_password, user_date_password_change FROM tbl_users WHERE user_email = ? LIMIT 1',
          [email]
        );
        const user = rows[0];
        const encodedPassword = user ? user.user_password : await dummyPasswordHash;
        const passwordMatches = await verifyPassword(password, encodedPassword);
        if (!user || user.user_role === 'admin' || !passwordMatches) {
          return res.status(401).render('pages/login', { title: 'Sign in | Quick Quiz', csrfToken: req.session.csrfToken, expired: false, error: 'The email or password is incorrect.' });
        }
        const location = await lookupIpLocation(req.ip || '');
        await pool.execute(
          'INSERT INTO tbl_user_login_history (user_id, ip_address, city, region, country, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
          [user.user_id, req.ip || null, location.city || null, location.region || null, location.country || null,
            typeof req.get('user-agent') === 'string' ? req.get('user-agent').slice(0, 500) : null]
        );
        await regenerateSession(req);
        req.session.user = {
          id: user.user_id,
          firstName: user.user_firstname,
          middleName: user.user_middlename,
          lastName: user.user_lastname,
          contact: user.user_contact,
          email: user.user_email,
          role: user.user_role
        };
        req.session.mustChangePassword = !user.user_date_password_change;
        req.session.lastActivity = Date.now();
        req.session.csrfToken = csrfToken();
        await saveSession(req);
        res.redirect(req.session.mustChangePassword ? '/change-password' : rolePath(user.user_role));
      } catch (error) { next(error); }
    },
    adminShow: (req, res) => {
      if (req.session.user) return res.redirect(req.session.mustChangePassword ? '/change-password' : rolePath(req.session.user.role));
      req.session.csrfToken ||= csrfToken();
      res.set('Cache-Control', 'no-store');
      res.render('pages/admin-login', { title: 'Administrator sign in | Quick Quiz', csrfToken: req.session.csrfToken, expired: req.query.expired === '1', error: null });
    },
    adminSubmit: async (req, res, next) => {
      try {
        res.set('Cache-Control', 'no-store');
        const body = req.body || {};
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        if (!email || !password || email.length > 254 || password.length > 128) {
          return res.status(400).render('pages/admin-login', { title: 'Administrator sign in | Quick Quiz', csrfToken: req.session.csrfToken, expired: false, error: 'Enter a valid email address and password.' });
        }
        const [rows] = await pool.execute(
          `SELECT admin_id AS user_id, admin_firstname AS user_firstname,
            admin_middlename AS user_middlename, admin_lastname AS user_lastname,
            admin_contact AS user_contact, admin_email AS user_email,
            'admin' AS user_role, admin_password AS user_password,
            admin_date_password_change AS user_date_password_change
           FROM tbl_admins WHERE admin_email = ? LIMIT 1`,
          [email]
        );
        const user = rows[0];
        const passwordMatches = await verifyPassword(password, user ? user.user_password : await dummyPasswordHash);
        if (!user || user.user_role !== 'admin' || !passwordMatches) {
          return res.status(401).render('pages/admin-login', { title: 'Administrator sign in | Quick Quiz', csrfToken: req.session.csrfToken, expired: false, error: 'The email or password is incorrect.' });
        }
        const location = await lookupIpLocation(req.ip || '');
        await pool.execute('INSERT INTO tbl_admin_login_history (admin_id, ip_address, city, region, country, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
          [user.user_id, req.ip || null, location.city || null, location.region || null, location.country || null,
            typeof req.get('user-agent') === 'string' ? req.get('user-agent').slice(0, 500) : null]);
        await regenerateSession(req);
        req.session.user = {
          id: user.user_id,
          firstName: user.user_firstname,
          middleName: user.user_middlename,
          lastName: user.user_lastname,
          contact: user.user_contact,
          email: user.user_email,
          role: user.user_role
        };
        req.session.mustChangePassword = !user.user_date_password_change;
        req.session.lastActivity = Date.now();
        req.session.csrfToken = csrfToken();
        await saveSession(req);
        res.redirect(req.session.mustChangePassword ? '/change-password' : '/admin/dashboard');
      } catch (error) { next(error); }
    }
  };
}

function createUserControllers(pool) {
  const settings = {
    show: async (req, res, next) => {
      try {
        res.set('Cache-Control', 'no-store');
        const [[account]] = await pool.execute(
          `SELECT user_firstname AS firstName, user_middlename AS middleName,
            user_lastname AS lastName, user_contact AS contact, user_email AS email,
            user_student_id AS studentId, DATE_FORMAT(user_birthday, '%Y-%m-%d') AS birthday
           FROM tbl_users WHERE user_id = ?`, [req.session.user.id]
        );
        const [loginHistory] = await pool.execute(
          `SELECT logged_in_at AS loggedInAt, ip_address AS ipAddress, city, region, country, user_agent AS userAgent
           FROM tbl_user_login_history WHERE user_id = ? ORDER BY logged_in_at DESC LIMIT 30`, [req.session.user.id]
        );
        const feedback = req.session.accountSettingsFeedback || null;
        delete req.session.accountSettingsFeedback;
        res.render('pages/account-settings', { title: 'Account settings | Quick Quiz', user: req.session.user, account, csrfToken: req.session.csrfToken, loginHistory, feedback });
      } catch (error) { next(error); }
    },
    updateProfile: async (req, res, next) => {
      const body = req.body || {};
      const values = {
        firstName: typeof body.firstName === 'string' ? body.firstName.trim() : '',
        middleName: typeof body.middleName === 'string' ? body.middleName.trim() : '',
        lastName: typeof body.lastName === 'string' ? body.lastName.trim() : '',
        contact: typeof body.contact === 'string' ? body.contact.trim() : '',
        email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : '',
        studentId: typeof body.studentId === 'string' ? body.studentId.trim().toUpperCase() : '',
        birthday: typeof body.birthday === 'string' ? body.birthday.trim() : ''
      };
      const errors = [];
      if (!values.firstName || values.firstName.length > 100) errors.push('First name is required and must be 100 characters or fewer.');
      if (values.middleName.length > 100) errors.push('Middle name must be 100 characters or fewer.');
      if (!values.lastName || values.lastName.length > 100) errors.push('Last name is required and must be 100 characters or fewer.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email) || values.email.length > 254) errors.push('Enter a valid email address.');
      if (values.contact.length > 30) errors.push('Contact must be 30 characters or fewer.');
      if (req.session.user.role === 'student' && !/^\d{4}-\d{4}-[A-Z]$/.test(values.studentId)) errors.push('Student ID must match YYYY-NNNN-X.');
      if (values.birthday && (!/^\d{4}-\d{2}-\d{2}$/.test(values.birthday) || Number.isNaN(Date.parse(`${values.birthday}T00:00:00Z`)))) errors.push('Enter a valid birthday.');
      try {
        if (!errors.length) {
          await pool.execute(
            `UPDATE tbl_users SET user_firstname = ?, user_middlename = ?, user_lastname = ?,
              user_contact = ?, user_email = ?, user_student_id = ?, user_birthday = ? WHERE user_id = ?`,
            [values.firstName, values.middleName || null, values.lastName, values.contact || null, values.email,
              req.session.user.role === 'student' ? values.studentId : null, values.birthday || null, req.session.user.id]
          );
          Object.assign(req.session.user, values);
          req.session.accountSettingsFeedback = { type: 'success', message: 'Your profile was updated.' };
        } else req.session.accountSettingsFeedback = { type: 'error', message: errors.join(' ') };
        res.redirect('/account/settings');
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
          req.session.accountSettingsFeedback = { type: 'error', message: 'An account with that email address already exists.' };
          return res.redirect('/account/settings');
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
        const [[account]] = await pool.execute('SELECT user_password AS passwordHash FROM tbl_users WHERE user_id = ?', [req.session.user.id]);
        const errors = [];
        if (!account || !await verifyPassword(currentPassword, account.passwordHash)) errors.push('Your current password is incorrect.');
        errors.push(...validatePassword(password));
        if (password !== confirmation) errors.push('The passwords do not match.');
        if (errors.length) req.session.accountSettingsFeedback = { type: 'error', message: errors.join(' ') };
        else {
          await pool.execute('UPDATE tbl_users SET user_password = ?, user_date_password_change = CURRENT_TIMESTAMP WHERE user_id = ?', [await hashPassword(password), req.session.user.id]);
          req.session.mustChangePassword = false;
          req.session.accountSettingsFeedback = { type: 'success', message: 'Your password was changed.' };
        }
        res.redirect('/account/settings');
      } catch (error) { next(error); }
    }
  };
  const changePassword = {
    show: (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.render('pages/change-password', { title: 'Change password | Quick Quiz', user: req.session.user, csrfToken: req.session.csrfToken, errors: [] });
    },
    submit: async (req, res, next) => {
      try {
        res.set('Cache-Control', 'no-store');
        const body = req.body || {};
        const password = typeof body.password === 'string' ? body.password : '';
        const confirmation = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
        const errors = validatePassword(password);
        if (password !== confirmation) errors.push('The passwords do not match.');
        if (errors.length) {
          res.set('Cache-Control', 'no-store');
          return res.status(400).render('pages/change-password', { title: 'Change password | Quick Quiz', user: req.session.user, csrfToken: req.session.csrfToken, errors });
        }
        const passwordHash = await hashPassword(password);
        if (req.session.user.role === 'admin') {
          await pool.execute(
            'UPDATE tbl_admins SET admin_password = ?, admin_date_password_change = CURRENT_TIMESTAMP WHERE admin_id = ?',
            [passwordHash, req.session.user.id]
          );
        } else {
          await pool.execute(
            'UPDATE tbl_users SET user_password = ?, user_date_password_change = CURRENT_TIMESTAMP WHERE user_id = ?',
            [passwordHash, req.session.user.id]
          );
        }
        req.session.mustChangePassword = false;
        req.session.csrfToken = csrfToken();
        req.session.lastActivity = Date.now();
        await saveSession(req);
      res.redirect(rolePath(req.session.user.role));
      } catch (error) { next(error); }
    }
  };

  return {
    settings,
    changePassword,
    activity: async (req, res, next) => {
      try {
        req.session.lastActivity = Date.now();
        await saveSession(req);
        res.sendStatus(204);
      } catch (error) { next(error); }
    },
    logout: async (req, res, next) => {
      try {
        const loginPath = req.session.user?.role === 'admin' ? '/admin/login' : '/login';
        await destroySession(req);
        res.clearCookie('quickquiz.sid', { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' });
        res.redirect(loginPath);
      } catch (error) { next(error); }
    },
    rolePage: (role) => (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.render(`pages/${role}`, {
        title: `${role[0].toUpperCase()}${role.slice(1)} | Quick Quiz`,
        user: req.session.user,
        csrfToken: req.session.csrfToken
      });
    }
  };
}

module.exports = { createLoginController, createUserControllers };
