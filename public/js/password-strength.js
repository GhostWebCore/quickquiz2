'use strict';
(() => {
  const form = document.getElementById('password-form');
  const password = document.getElementById('new-password');
  const confirm = document.getElementById('confirm-password');
  const match = document.getElementById('password-match');
  const rules = {
    length: (value) => value.length >= 12 && value.length <= 128,
    lower: (value) => /[a-z]/.test(value),
    upper: (value) => /[A-Z]/.test(value),
    number: (value) => /\d/.test(value),
    symbol: (value) => /[^A-Za-z0-9]/.test(value)
  };
  function update() {
    for (const [name, check] of Object.entries(rules)) {
      const item = form.querySelector(`[data-rule="${name}"]`);
      const valid = check(password.value);
      item.setAttribute('aria-label', `${valid ? 'Met' : 'Needs'}: ${item.textContent}`);
      item.dataset.met = String(valid);
    }
    match.textContent = confirm.value && confirm.value !== password.value ? 'Passwords do not match.' : '';
  }
  password.addEventListener('input', update);
  confirm.addEventListener('input', update);
  form.addEventListener('submit', (event) => {
    update();
    if (Object.values(rules).some((check) => !check(password.value)) || password.value !== confirm.value) {
      event.preventDefault();
      match.textContent = password.value !== confirm.value ? 'Enter matching passwords.' : 'Meet all password requirements before continuing.';
    }
  });
})();
