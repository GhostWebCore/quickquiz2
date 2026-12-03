'use strict';
(() => {
  const nav = document.querySelector('.faculty-nav-actions');
  const toggle = nav?.querySelector('.faculty-nav-toggle');
  const menu = nav?.querySelector('.faculty-nav-menu');
  const sidebar = document.querySelector('.faculty-sidebar');
  const backdrop = document.querySelector('.faculty-sidebar-backdrop');
  const mobile = window.matchMedia('(max-width: 760px)');
  let backdropCloseTimer;
  if (!nav || !toggle || !menu) return;
  if (sidebar && backdrop) document.body.append(backdrop, sidebar);

  function setOpen(open, returnFocus = false) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
    toggle.setAttribute('aria-controls', mobile.matches && sidebar ? 'faculty-sidebar' : 'faculty-nav-menu');
    if (mobile.matches && sidebar && backdrop) {
      window.clearTimeout(backdropCloseTimer);
      sidebar.classList.toggle('is-open', open);
      sidebar.setAttribute('aria-hidden', String(!open));
      sidebar.inert = !open;
      if (open) backdrop.hidden = false;
      else backdropCloseTimer = window.setTimeout(() => { backdrop.hidden = true; }, 280);
      document.body.classList.toggle('faculty-sidebar-open', open);
      menu.classList.remove('is-open');
      if (open) sidebar.querySelector('a, button')?.focus();
      else if (returnFocus) toggle.focus();
    } else {
      menu.classList.toggle('is-open', open);
      if (sidebar && backdrop) {
        sidebar.classList.remove('is-open');
        sidebar.setAttribute('aria-hidden', 'true');
        sidebar.inert = true;
        backdrop.hidden = true;
        document.body.classList.remove('faculty-sidebar-open');
      }
    }
  }

  toggle.addEventListener('click', () => {
    setOpen(toggle.getAttribute('aria-expanded') !== 'true');
  });
  document.addEventListener('click', (event) => {
    if (!nav.contains(event.target) && !sidebar?.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      setOpen(false, true);
    }
  });
  menu.addEventListener('click', (event) => {
    if (event.target.closest('a')) setOpen(false);
  });
  backdrop?.addEventListener('click', () => setOpen(false, true));
  sidebar?.querySelectorAll('[data-sidebar-close]').forEach((button) => button.addEventListener('click', () => setOpen(false, true)));
  sidebar?.addEventListener('click', (event) => {
    if (event.target.closest('a')) setOpen(false);
  });
  mobile.addEventListener('change', () => setOpen(false));
})();
