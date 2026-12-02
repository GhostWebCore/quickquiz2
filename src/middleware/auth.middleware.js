'use strict';
const IDLE_TIMEOUT_MS = 15 * 60 * 1000;

function destroySession(req) {
  return new Promise((resolve) => req.session.destroy(() => resolve()));
}

function clearSessionCookie(req, res) {
  res.clearCookie('quickquiz.sid', { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' });
}

function requireAuth(req, res, next) {
  if (!req.session.user) return res.redirect('/login');
  if (Date.now() - req.session.lastActivity > IDLE_TIMEOUT_MS) {
    const loginPath = req.session.user.role === 'admin' ? '/admin/login?expired=1' : '/login?expired=1';
    return destroySession(req).then(() => {
      clearSessionCookie(req, res);
      res.redirect(loginPath);
    }).catch(next);
  }
  next();
}

function requireRole(role) {
  return [requireAuth, (req, res, next) => {
    if (req.session.user.role !== role) return res.redirect(rolePath(req.session.user.role));
    if (req.session.mustChangePassword) return res.redirect('/change-password');
    next();
  }];
}

function requireApiRole(role) {
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.session.user) return res.status(401).json({ error: 'Sign in to continue.', redirect: '/login' });
    if (Date.now() - req.session.lastActivity > IDLE_TIMEOUT_MS) {
      const loginPath = req.session.user.role === 'admin' ? '/admin/login?expired=1' : '/login?expired=1';
      return destroySession(req).then(() => {
        clearSessionCookie(req, res);
        res.status(401).json({ error: 'Your session expired. Sign in again.', redirect: loginPath });
      }).catch(next);
    }
    if (req.session.mustChangePassword) return res.status(403).json({ error: 'Change your password before continuing.', redirect: '/change-password' });
    if (req.session.user.role !== role) return res.status(403).json({ error: 'You do not have permission to access this resource.' });
    next();
  };
}

function rolePath(role) {
  return ({ student: '/student_page', parent: '/parent_page', faculty: '/faculty_page', admin: '/admin/dashboard' })[role] || '/login';
}

function requirePasswordChange(req, res, next) {
  requireAuth(req, res, () => {
    if (!req.session.mustChangePassword) return res.redirect(rolePath(req.session.user.role));
    next();
  });
}

function verifyCsrf(req, res, next) {
  const token = req.get('x-csrf-token') || req.body?.csrfToken;
  if (!token || token !== req.session.csrfToken) return res.status(403).send('Your session has expired. Reload the page and try again.');
  next();
}

module.exports = { IDLE_TIMEOUT_MS, requireAuth, requireRole, requireApiRole, requirePasswordChange, rolePath, verifyCsrf, clearSessionCookie };
