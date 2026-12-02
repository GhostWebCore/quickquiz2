'use strict';
(() => {
  const csrfToken = document.body.dataset.csrfToken;
  const idleLimit = 15 * 60 * 1000;
  let lastActivity = Date.now();
  let lastPing = 0;
  let endingSession = false;

  async function expireSession() {
    if (endingSession) return;
    endingSession = true;
    try {
      await fetch('/logout', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: '{}' });
    } finally {
      window.location.replace('/login?expired=1');
    }
  }

  async function recordActivity() {
    const now = Date.now();
    if (endingSession || now - lastActivity >= idleLimit) return expireSession();
    lastActivity = now;
    if (now - lastPing < 60000) return;
    lastPing = now;
    try {
      const response = await fetch('/session/activity', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: '{}' });
      if (response.status === 401 || response.redirected) expireSession();
    } catch { /* The server still expires the session after its last activity ping. */ }
  }

  for (const eventName of ['pointermove', 'keydown', 'click', 'touchstart', 'wheel']) {
    window.addEventListener(eventName, recordActivity, { passive: true });
  }
  window.setInterval(() => {
    if (Date.now() - lastActivity >= idleLimit) expireSession();
  }, 1000);
})();
