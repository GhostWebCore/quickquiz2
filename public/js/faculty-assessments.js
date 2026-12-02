'use strict';
(() => {
  const body = document.body;
  const csrfToken = body.dataset.csrfToken;
  const list = document.getElementById('assessment-list');
  const feedback = document.getElementById('assessment-feedback');
  const count = document.getElementById('assessment-count');
  const search = document.getElementById('assessment-search');
  const showMore = document.getElementById('show-more');
  const assessmentDialog = document.getElementById('assessment-dialog');
  const assessmentForm = document.getElementById('assessment-form');
  const deleteDialog = document.getElementById('delete-dialog');
  const deleteButton = document.getElementById('confirm-delete');
  const toast = document.getElementById('faculty-toast');
  const nameInput = document.getElementById('assessment-name');
  const formError = document.getElementById('assessment-form-error');
  const saveButton = document.getElementById('assessment-save');
  const dateInput = document.getElementById('assessment-date');
  const endDateInput = document.getElementById('assessment-end-date');
  const timeInput = document.getElementById('assessment-time-start');
  let nextOffset = null;
  let loadedCount = 0;
  let activeAssessmentId = null;
  let deleteAssessment = null;
  let querySequence = 0;
  let searchTimer;
  let toastTimer;

  function formatDate(value, options = { year: 'numeric', month: 'short', day: 'numeric' }) {
    if (!value) return 'Date not set';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
    if (Number.isNaN(date.valueOf())) return 'Date not set';
    return new Intl.DateTimeFormat(undefined, options).format(date);
  }

  function localDateValue(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function updateDateTimeLimits() {
    const today = localDateValue();
    dateInput.min = today;
    endDateInput.min = dateInput.value || today;
    if (dateInput.value === today) {
      const nextMinute = new Date();
      nextMinute.setMinutes(nextMinute.getMinutes() + 1, 0, 0);
      timeInput.min = `${String(nextMinute.getHours()).padStart(2, '0')}:${String(nextMinute.getMinutes()).padStart(2, '0')}`;
    } else {
      timeInput.removeAttribute('min');
    }
  }

  function formatTime(value) {
    if (!value) return '';
    const [hours, minutes] = value.split(':').map(Number);
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12: true })
      .format(new Date(2000, 0, 1, hours, minutes));
  }

  function showToast(message, isError = false) {
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle('is-error', isError);
    toast.classList.add('is-visible');
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 3500);
  }

  async function copyText(value) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        return;
      } catch { /* Use the local clipboard fallback below. */ }
    }
    const input = document.createElement('textarea');
    input.value = value;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.append(input);
    input.select();
    const copied = document.execCommand('copy');
    input.remove();
    if (!copied) throw new Error('Clipboard access is unavailable.');
  }

  function setFeedback(message = '', isError = false) {
    feedback.textContent = message;
    feedback.classList.toggle('is-error', isError);
  }

  function iconCalendar() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const rect = document.createElementNS(svg.namespaceURI, 'rect');
    rect.setAttribute('x', '3'); rect.setAttribute('y', '5'); rect.setAttribute('width', '18'); rect.setAttribute('height', '16'); rect.setAttribute('rx', '2');
    const lines = document.createElementNS(svg.namespaceURI, 'path');
    lines.setAttribute('d', 'M16 3v4M8 3v4M3 10h18');
    svg.append(rect, lines);
    return svg;
  }

  function makeAction(label, action, id, disabled = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `assessment-action${action === 'delete' ? ' delete' : ''}`;
    button.textContent = label;
    button.dataset.action = action;
    button.dataset.id = String(id);
    if (disabled) {
      button.disabled = true;
      button.title = 'View will be available in a future update.';
    }
    return button;
  }

  function renderCard(item) {
    const card = document.createElement('article');
    card.className = 'assessment-card';

    const top = document.createElement('div');
    top.className = 'assessment-card-top';
    const title = document.createElement('h3');
    title.textContent = item.assessment_name;
    top.append(title);

    const date = document.createElement('p');
    date.className = 'assessment-card-date';
    date.append(iconCalendar(), document.createTextNode(`${formatDate(item.assessment_date)} – ${formatDate(item.assessment_end_date)}`));

    const timing = document.createElement('div');
    timing.className = 'assessment-card-timing';
    if (item.assessment_time_start) {
      const start = document.createElement('span');
      start.textContent = `Starts ${formatTime(item.assessment_time_start)}`;
      timing.append(start);
    }
    if (item.assessment_timer) {
      const duration = document.createElement('span');
      duration.textContent = `${item.assessment_timer} min timer`;
      timing.append(duration);
    }
    if (item.assessment_time_end) {
      const ended = document.createElement('span');
      ended.className = 'assessment-ended-at';
      ended.textContent = `Ended ${formatDate(item.assessment_time_end, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}`;
      timing.append(ended);
    }

    const codeRow = document.createElement('div');
    codeRow.className = 'assessment-code-row';
    const codeLabel = document.createElement('span');
    codeLabel.className = 'assessment-code-label';
    codeLabel.textContent = 'Assessment code';
    const codeValue = document.createElement('code');
    codeValue.className = 'assessment-code-value';
    codeValue.textContent = '••••••••';
    codeValue.dataset.visible = 'false';
    const codeActions = document.createElement('div');
    codeActions.className = 'assessment-code-actions';
    const toggleCode = document.createElement('button');
    toggleCode.type = 'button';
    toggleCode.className = 'assessment-code-button';
    toggleCode.dataset.action = 'toggle-code';
    toggleCode.textContent = 'Show';
    toggleCode.setAttribute('aria-label', 'Show assessment code');
    toggleCode.setAttribute('aria-pressed', 'false');
    const copyCode = document.createElement('button');
    copyCode.type = 'button';
    copyCode.className = 'assessment-code-button';
    copyCode.dataset.action = 'copy-code';
    copyCode.textContent = 'Copy';
    copyCode.setAttribute('aria-label', 'Copy assessment code');
    codeActions.append(toggleCode, copyCode);
    codeRow.append(codeLabel, codeValue, codeActions);

    const badges = document.createElement('div');
    badges.className = 'assessment-badges';
    const typeBadge = document.createElement('span');
    typeBadge.className = 'assessment-badge type';
    typeBadge.textContent = item.assessment_type;
    const statusBadge = document.createElement('span');
    statusBadge.className = `assessment-badge status-${item.assessment_status.toLowerCase()}`;
    statusBadge.textContent = item.assessment_status;
    badges.append(typeBadge, statusBadge);

    const footer = document.createElement('div');
    footer.className = 'assessment-card-footer';
    const created = document.createElement('span');
    created.className = 'assessment-created';
    created.textContent = `Created ${formatDate(item.date_created)}`;
    const actions = document.createElement('div');
    actions.className = 'assessment-actions';
    actions.append(
      makeAction('View', 'view', item.assessment_id),
      makeAction('Results', 'results', item.assessment_id),
      makeAction('Edit', 'edit', item.assessment_id),
      makeAction('Delete', 'delete', item.assessment_id)
    );
    footer.append(created, actions);
    card.append(top, date);
    if (timing.childElementCount) card.append(timing);
    card.append(codeRow);
    card.append(badges, footer);
    card.dataset.item = JSON.stringify(item);
    return card;
  }

  function renderEmpty(isSearch) {
    const empty = document.createElement('div');
    empty.className = 'assessment-empty';
    const mark = document.createElement('span');
    mark.className = 'assessment-empty-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = isSearch ? '⌕' : '＋';
    const heading = document.createElement('h3');
    heading.textContent = isSearch ? 'No matching assessments' : 'No assessments yet';
    const description = document.createElement('p');
    description.textContent = isSearch ? 'Try a different search term.' : 'Create your first assessment to get started.';
    empty.append(mark, heading, description);
    list.replaceChildren(empty);
  }

  async function loadAssessments(append = false) {
    const sequence = ++querySequence;
    const offset = append ? nextOffset : 0;
    if (append && offset === null) return;
    list.setAttribute('aria-busy', 'true');
    if (!append) {
      setFeedback('Loading assessments...');
      showMore.hidden = true;
    }
    try {
      const params = new URLSearchParams({ search: search.value.trim(), offset: String(offset) });
      const response = await fetch(`/api/assessments?${params}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json();
      if (sequence !== querySequence) return;
      if (!response.ok) {
        if (response.status === 401 && result.redirect) window.location.assign(result.redirect);
        throw new Error(result.error || 'Could not load assessments.');
      }
      if (!append) {
        list.replaceChildren();
        loadedCount = 0;
      }
      for (const item of result.items) list.append(renderCard(item));
      loadedCount += result.items.length;
      nextOffset = result.nextOffset;
      count.textContent = loadedCount ? `${loadedCount} loaded` : '';
      setFeedback('');
      showMore.hidden = nextOffset === null;
      if (!loadedCount) renderEmpty(Boolean(search.value.trim()));
    } catch (error) {
      if (sequence !== querySequence) return;
      if (!append) list.replaceChildren();
      setFeedback(error.message || 'Could not load assessments. Try again.', true);
    } finally {
      if (sequence === querySequence) list.setAttribute('aria-busy', 'false');
    }
  }

  async function refreshVisibleCards() {
    if (!loadedCount || document.hidden || searchTimer || assessmentDialog.open || deleteDialog.open) return;
    const query = search.value.trim();
    const targetCount = loadedCount;
    const sequence = ++querySequence;
    const items = [];
    let refreshedNextOffset = null;
    try {
      for (let offset = 0; offset < targetCount; offset += 10) {
        const params = new URLSearchParams({ search: query, offset: String(offset) });
        const response = await fetch(`/api/assessments?${params}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
        const result = await response.json();
        if (sequence !== querySequence) return;
        if (!response.ok) {
          if (response.status === 401 && result.redirect) window.location.assign(result.redirect);
          throw new Error(result.error || 'Could not refresh assessments.');
        }
        items.push(...result.items);
        refreshedNextOffset = result.nextOffset;
        if (result.items.length < 10) {
          refreshedNextOffset = null;
          break;
        }
      }
      if (sequence !== querySequence) return;
      loadedCount = items.length;
      nextOffset = refreshedNextOffset;
      list.replaceChildren(...items.map(renderCard));
      count.textContent = loadedCount ? `${loadedCount} loaded` : '';
      setFeedback('');
      showMore.hidden = nextOffset === null;
      if (!loadedCount) renderEmpty(Boolean(query));
    } catch (error) {
      if (sequence === querySequence) setFeedback(error.message || 'Could not refresh assessments.', true);
    }
  }

  function openCreateDialog() {
    activeAssessmentId = null;
    assessmentForm.reset();
    updateDateTimeLimits();
    document.getElementById('assessment-status').textContent = 'PENDING';
    document.getElementById('assessment-status-field').hidden = true;
    document.getElementById('assessment-end-field').hidden = true;
    document.getElementById('assessment-dialog-title').textContent = 'New assessment';
    document.getElementById('assessment-dialog-description').textContent = 'Add the basic information. You can update it later.';
    saveButton.textContent = 'Create assessment';
    formError.textContent = '';
    formError.classList.remove('is-warning');
    assessmentDialog.showModal();
    nameInput.focus();
  }

  function openEditDialog(item) {
    activeAssessmentId = item.assessment_id;
    nameInput.value = item.assessment_name;
    document.getElementById('assessment-type').value = item.assessment_type;
    document.getElementById('assessment-date').value = item.assessment_date;
    endDateInput.value = item.assessment_end_date;
    document.getElementById('assessment-time-start').value = item.assessment_time_start || '';
    document.getElementById('assessment-timer').value = item.assessment_timer || '';
    document.getElementById('assessment-status').textContent = item.assessment_status;
    document.getElementById('assessment-status-field').hidden = false;
    document.getElementById('assessment-end-field').hidden = false;
    document.getElementById('assessment-time-end').textContent = item.assessment_time_end
      ? formatDate(item.assessment_time_end, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
      : 'Not finished';
    updateDateTimeLimits();
    document.getElementById('assessment-dialog-title').textContent = 'Update assessment';
    document.getElementById('assessment-dialog-description').textContent = 'Update the schedule. Status changes automatically when its start or end date arrives.';
    saveButton.textContent = 'Save changes';
    formError.textContent = '';
    formError.classList.remove('is-warning');
    assessmentDialog.showModal();
    nameInput.focus();
  }

  async function submitAssessment(event) {
    event.preventDefault();
    updateDateTimeLimits();
    if (!assessmentForm.reportValidity()) return;
    const values = Object.fromEntries(new FormData(assessmentForm).entries());
    saveButton.disabled = true;
    saveButton.textContent = activeAssessmentId ? 'Saving...' : 'Creating...';
    formError.textContent = '';
    formError.classList.remove('is-warning');
    try {
      const response = await fetch(activeAssessmentId ? `/api/assessments/${activeAssessmentId}` : '/api/assessments', {
        method: activeAssessmentId ? 'PUT' : 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify(values)
      });
      const result = response.status === 204 ? {} : await response.json();
      if (response.status === 401 && result.redirect) window.location.assign(result.redirect);
      if (!response.ok) throw new Error(result.error || 'Could not save this assessment.');
      assessmentDialog.close();
      await loadAssessments();
      showToast(activeAssessmentId ? 'Assessment updated.' : 'Assessment created.');
    } catch (error) {
      formError.textContent = error.message || 'Could not save this assessment. Try again.';
      formError.classList.toggle('is-warning', error.message === 'Assessment name is duplicate.');
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = activeAssessmentId ? 'Save changes' : 'Create assessment';
    }
  }

  function openDeleteDialog(item) {
    deleteAssessment = item;
    document.getElementById('delete-description').textContent = `“${item.assessment_name}” will be permanently removed. This action cannot be undone.`;
    document.getElementById('delete-error').textContent = '';
    deleteDialog.showModal();
  }

  async function removeAssessment() {
    if (!deleteAssessment) return;
    deleteButton.disabled = true;
    deleteButton.textContent = 'Deleting...';
    try {
      const response = await fetch(`/api/assessments/${deleteAssessment.assessment_id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'X-CSRF-Token': csrfToken }
      });
      const result = response.status === 204 ? {} : await response.json();
      if (response.status === 401 && result.redirect) window.location.assign(result.redirect);
      if (!response.ok) throw new Error(result.error || 'Could not delete this assessment.');
      deleteDialog.close();
      deleteAssessment = null;
      await loadAssessments();
      showToast('Assessment deleted.');
    } catch (error) {
      document.getElementById('delete-error').textContent = error.message || 'Could not delete this assessment. Try again.';
    } finally {
      deleteButton.disabled = false;
      deleteButton.textContent = 'Delete assessment';
    }
  }

  document.getElementById('new-assessment').addEventListener('click', openCreateDialog);
  assessmentForm.addEventListener('submit', submitAssessment);
  showMore.addEventListener('click', () => loadAssessments(true));
  deleteButton.addEventListener('click', removeAssessment);
  document.querySelectorAll('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
  list.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.disabled) return;
    const card = button.closest('.assessment-card');
    if (!card) return;
    const item = JSON.parse(card.dataset.item);
    if (button.dataset.action === 'toggle-code') {
      const codeValue = card.querySelector('.assessment-code-value');
      const visible = codeValue.dataset.visible !== 'true';
      codeValue.textContent = visible ? item.assessment_code : '••••••••';
      codeValue.dataset.visible = String(visible);
      button.textContent = visible ? 'Hide' : 'Show';
      button.setAttribute('aria-label', `${visible ? 'Hide' : 'Show'} assessment code`);
      button.setAttribute('aria-pressed', String(visible));
      return;
    }
    if (button.dataset.action === 'copy-code') {
      try {
        await copyText(item.assessment_code);
        showToast('Assessment code copied.');
      } catch {
        showToast('Could not copy the assessment code. Show it and copy it manually.', true);
      }
      return;
    }
    if (button.dataset.action === 'view') window.location.assign(`/faculty/assessments/${item.assessment_id}`);
    if (button.dataset.action === 'results') window.location.assign(`/faculty/assessments/${item.assessment_id}/results`);
    if (button.dataset.action === 'edit') openEditDialog(item);
    if (button.dataset.action === 'delete') openDeleteDialog(item);
  });
  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      searchTimer = null;
      loadAssessments();
    }, 250);
  });
  dateInput.addEventListener('input', updateDateTimeLimits);
  dateInput.addEventListener('change', updateDateTimeLimits);
  endDateInput.addEventListener('input', updateDateTimeLimits);
  endDateInput.addEventListener('change', updateDateTimeLimits);
  timeInput.addEventListener('focus', updateDateTimeLimits);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      search.value = '';
      loadAssessments();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
      event.preventDefault();
      search.focus();
    }
  });

  loadAssessments();
  window.setInterval(refreshVisibleCards, 30000);
})();
