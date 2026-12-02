'use strict';
(() => {
  const password = document.getElementById('password');
  const toggle = document.getElementById('password-toggle');
  toggle.addEventListener('click', () => {
    const reveal = password.type === 'password';
    password.type = reveal ? 'text' : 'password';
    toggle.textContent = reveal ? 'Hide' : 'Show';
    toggle.setAttribute('aria-pressed', String(reveal));
    password.focus();
  });
})();
