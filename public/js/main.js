'use strict';
(() => {
  const toggle = document.getElementById('menuToggle');
  const menu = document.getElementById('navMenu');
  const header = document.getElementById('siteHeader');

  function setMenu(open) {
    menu.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }

  toggle.addEventListener('click', () => setMenu(toggle.getAttribute('aria-expanded') !== 'true'));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.classList.contains('open')) {
      setMenu(false);
      toggle.focus();
    }
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth >= 980) setMenu(false);
  });
  document.addEventListener('click', (event) => {
    if (menu.classList.contains('open') && !menu.contains(event.target) && !toggle.contains(event.target)) setMenu(false);
  });

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (link.dataset.dialog === 'info') {
        event.preventDefault();
        showInfo(link);
        return;
      }
      const id = link.getAttribute('href');
      if (id.length < 2) return;
      const target = document.querySelector(id);
      if (!target) return;
      event.preventDefault();
      setMenu(false);
      target.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
      history.replaceState(null, '', id);
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    });
  });

  const links = Array.from(document.querySelectorAll('.nav-links a'));
  const sections = links.map((link) => document.querySelector(link.getAttribute('href')));
  function updateHeader() {
    header.classList.toggle('scrolled', window.scrollY > 8);
    let current = 0;
    const position = window.scrollY + 140;
    sections.forEach((section, index) => {
      if (section && section.offsetTop <= position) current = index;
    });
    if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) current = links.length - 1;
    links.forEach((link, index) => {
      if (index === current) {
        link.classList.add('active');
        link.setAttribute('aria-current', 'true');
      } else {
        link.classList.remove('active');
        link.removeAttribute('aria-current');
      }
    });
  }
  window.addEventListener('scroll', updateHeader, { passive: true });
  updateHeader();

  const infoDialog = document.getElementById('infoDialog');
  let lastTrigger;
  function showInfo(trigger) {
    lastTrigger = trigger;
    document.getElementById('infoDialogTitle').textContent = trigger.dataset.title || 'Information';
    const close = document.getElementById('infoDialogClose');
    infoDialog.showModal();
    close.focus();
  }
  document.getElementById('infoDialogClose').addEventListener('click', () => {
    infoDialog.close();
    if (lastTrigger) lastTrigger.focus();
  });
  infoDialog.addEventListener('click', (event) => {
    if (event.target === infoDialog) infoDialog.close();
  });
  document.getElementById('year').textContent = new Date().getFullYear();
})();
