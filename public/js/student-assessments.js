'use strict';
(() => {
  const page = document.body;
  const csrfToken = page.dataset.csrfToken;
  const list = document.getElementById('student-assessment-list');
  const feedback = document.getElementById('student-assessment-feedback');
  const count = document.getElementById('student-assessment-count');
  const search = document.getElementById('student-assessment-search');
  const showMore = document.getElementById('student-show-more');
  const codeDialog = document.getElementById('student-code-dialog');
  const codeForm = document.getElementById('student-code-form');
  const codeInput = document.getElementById('student-assessment-code');
  const preview = document.getElementById('student-assessment-preview');
  const previewError = document.getElementById('student-code-error');
  const lookupButton = document.getElementById('lookup-assessment');
  const takeButton = document.getElementById('student-take-preview');
  const toast = document.getElementById('student-toast');
  const takeConfirmDialog = document.getElementById('take-confirm-dialog');
  const confirmTakeButton = document.getElementById('confirm-take-assessment');
  let nextOffset = null;
  let loadedCount = 0;
  let searchTimer;
  let toastTimer;
  let currentPreviewCode = '';
  let currentPreviewAssessment = null;
  let pendingTakeAction = null;

  function formatDate(value) {
    if (!value) return 'Not set';
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.valueOf())) return 'Not set';
    return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
  }

  function formatTime(value) {
    if (!value) return 'Not specified';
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

  async function api(url, method = 'GET', payload) {
    const headers = { Accept: 'application/json' };
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
    const response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers,
      body: payload === undefined ? undefined : JSON.stringify(payload)
    });
    const data = response.status === 204 ? {} : await response.json();
    if (response.status === 401 && data.redirect) window.location.assign(data.redirect);
    if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
    return data;
  }

  function makeButton(label, className, action, code) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.dataset.action = action;
    if (code) button.dataset.code = code;
    return button;
  }

  function renderCard(item) {
    const card = document.createElement('article');
    card.className = 'assessment-card student-assessment-card';
    const heading = document.createElement('div');
    heading.className = 'assessment-card-top';
    const title = document.createElement('h3');
    title.textContent = item.assessment_name;
    heading.append(title);

    const badges = document.createElement('div');
    badges.className = 'assessment-badges';
    const typeBadge = document.createElement('span');
    typeBadge.className = 'assessment-badge type';
    typeBadge.textContent = item.assessment_type;
    const statusBadge = document.createElement('span');
    statusBadge.className = `assessment-badge status-${item.assessment_status.toLowerCase()}`;
    statusBadge.textContent = item.assessment_status;
    badges.append(typeBadge, statusBadge);

    const details = document.createElement('dl');
    details.className = 'student-task-details';
    const values = [
      ['Faculty', item.faculty_name || 'Not assigned'],
      ['Date', formatDate(item.assessment_date)],
      ['Ends', formatDate(item.assessment_end_date)],
      ['Starts', formatTime(item.assessment_time_start)],
      ['Timer', item.assessment_timer ? `${item.assessment_timer} minutes` : 'No timer']
    ];
    for (const [label, value] of values) {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = label;
      description.textContent = value;
      row.append(term, description);
      details.append(row);
    }

    const footer = document.createElement('div');
    footer.className = 'student-task-footer';
    const enrolled = document.createElement('span');
    enrolled.className = 'assessment-created';
    enrolled.textContent = `Enrolled ${formatDate(item.enrolled_date)}`;
    const completed = item.enrollment_status === 'COMPLETED';
    if (completed) {
      const viewScore = document.createElement('a');
      viewScore.className = 'btn btn-primary student-take-button student-view-score';
      viewScore.href = `/view_score/${encodeURIComponent(item.assessment_id)}`;
      viewScore.textContent = 'View score';
      footer.append(enrolled, viewScore);
    } else {
      const take = makeButton(completed ? 'Submitted · awaiting results' : item.is_available ? 'Take assessment' : 'Not available', 'btn btn-primary student-take-button', 'take-task', item.assessment_code);
      take.dataset.assessmentName = item.assessment_name;
      take.dataset.timer = item.assessment_timer || '';
      take.disabled = completed || !item.is_available;
      footer.append(enrolled, take);
    }
    card.append(heading, badges, details, footer);
    return card;
  }

  function renderEmpty(isSearch) {
    const empty = document.createElement('div');
    empty.className = 'assessment-empty student-empty';
    const mark = document.createElement('span');
    mark.className = 'assessment-empty-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = isSearch ? '?' : '+';
    const title = document.createElement('h3');
    title.textContent = isSearch ? 'No matching assessments' : 'No assessment tasks yet';
    const description = document.createElement('p');
    description.textContent = isSearch
      ? 'Try a different assessment or faculty name.'
      : 'Enter the 8-character code shared by your faculty to join an assessment.';
    empty.append(mark, title, description);
    list.replaceChildren(empty);
  }

  async function loadAssessments(append = false) {
    const offset = append ? nextOffset : 0;
    if (append && offset === null) return;
    list.setAttribute('aria-busy', 'true');
    if (!append) {
      feedback.textContent = 'Loading your tasks...';
      feedback.classList.remove('is-error');
      showMore.hidden = true;
    }
    try {
      const params = new URLSearchParams({ search: search.value.trim(), offset: String(offset) });
      const result = await api(`/api/student/assessments?${params}`);
      if (!append) {
        list.replaceChildren();
        loadedCount = 0;
      }
      for (const item of result.items) list.append(renderCard(item));
      loadedCount += result.items.length;
      nextOffset = result.nextOffset;
      count.textContent = loadedCount ? `${loadedCount} loaded` : '';
      feedback.textContent = '';
      showMore.hidden = nextOffset === null;
      if (!loadedCount) renderEmpty(Boolean(search.value.trim()));
    } catch (error) {
      if (!append) list.replaceChildren();
      feedback.textContent = error.message || 'Could not load assessment tasks.';
      feedback.classList.add('is-error');
    } finally { list.setAttribute('aria-busy', 'false'); }
  }

  function setPreview(assessment) {
    document.getElementById('student-preview-name').textContent = assessment.assessment_name;
    document.getElementById('student-preview-type').textContent = assessment.assessment_type;
    const status = document.getElementById('student-preview-status');
    status.textContent = assessment.assessment_status;
    status.className = `assessment-badge status-${assessment.assessment_status.toLowerCase()}`;
    document.getElementById('student-preview-faculty').textContent = assessment.faculty_name || 'Not assigned';
    document.getElementById('student-preview-start').textContent = `${formatDate(assessment.assessment_date)} · ${formatTime(assessment.assessment_time_start)}`;
    document.getElementById('student-preview-end').textContent = formatDate(assessment.assessment_end_date);
    document.getElementById('student-preview-timer').textContent = assessment.assessment_timer ? `${assessment.assessment_timer} minutes` : 'No timer';
    const availability = document.getElementById('student-preview-availability');
    if (assessment.assessment_status === 'PENDING') {
      availability.textContent = 'This assessment has not been published yet. Enroll to add it to My assessments; you can take it after faculty publishes it.';
      availability.className = 'student-availability is-open';
    } else if (assessment.is_available) {
      availability.textContent = 'This assessment is open. Select Enroll & take to join and continue.';
      availability.className = 'student-availability is-open';
    } else {
      availability.textContent = assessment.assessment_status === 'CLOSED'
        ? 'This assessment is closed and cannot be joined.' : 'This assessment is not open for taking right now.';
      availability.className = 'student-availability';
    }
    preview.hidden = false;
    takeButton.disabled = assessment.assessment_status === 'CLOSED' || assessment.assessment_status === 'DONE'
      || (assessment.assessment_status === 'PUBLISHED' && !assessment.is_available);
    takeButton.textContent = assessment.assessment_status === 'CLOSED' || assessment.assessment_status === 'DONE' ? 'Done'
      : assessment.assessment_status === 'PENDING' ? 'Enroll'
        : assessment.is_available ? 'Enroll & take' : 'Unavailable';
    currentPreviewCode = codeInput.value.trim().toUpperCase();
    currentPreviewAssessment = assessment;
  }

  async function lookupAssessment(event) {
    event.preventDefault();
    if (!codeForm.reportValidity()) return;
    lookupButton.disabled = true;
    codeInput.disabled = true;
    lookupButton.textContent = 'Finding...';
    previewError.textContent = '';
    preview.hidden = true;
    takeButton.disabled = true;
    try {
      const result = await api('/api/student/assessments/preview', 'POST', { assessment_code: codeInput.value.trim().toUpperCase() });
      setPreview(result.assessment);
    } catch (error) { previewError.textContent = error.message; }
    finally {
      lookupButton.disabled = false;
      codeInput.disabled = false;
      lookupButton.textContent = 'Find';
    }
  }

  async function takeAssessment(code, button) {
    if (!code) return;
    if (button) {
      button.disabled = true;
      button.textContent = 'Opening...';
    }
    try {
      const result = await api('/api/student/assessments/take', 'POST', { assessment_code: code.toUpperCase() });
      window.location.assign(result.redirect);
    } catch (error) {
      if (button) {
        button.disabled = false;
        button.textContent = 'Take assessment';
      }
      showToast(error.message, true);
      await loadAssessments();
    }
  }

  function confirmTaking(assessmentName, timer, action) {
    document.getElementById('take-confirm-name').textContent = assessmentName;
    document.getElementById('take-confirm-time').textContent = timer
      ? `Time limit: ${timer} minutes.`
      : 'No countdown timer is set, but the assessment still closes on its scheduled end date.';
    pendingTakeAction = action;
    takeConfirmDialog.showModal();
  }

  async function enrollFromPreview(code, button) {
    if (!code || button.disabled) return;
    button.disabled = true;
    button.textContent = 'Enrolling...';
    previewError.textContent = '';
    try {
      const result = await api('/api/student/assessments/enroll', 'POST', { assessment_code: code.toUpperCase() });
      if (result.redirect) {
        window.location.assign(result.redirect);
        return;
      }
      button.textContent = 'Enrolled';
      const availability = document.getElementById('student-preview-availability');
      availability.textContent = 'You are enrolled. This assessment is now in My assessments and will be available when faculty publishes it.';
      availability.className = 'student-availability is-open';
      showToast('Enrolled. Assessment added to My assessments.');
      await loadAssessments();
    } catch (error) {
      previewError.textContent = error.message || 'Could not enroll in this assessment.';
      button.disabled = false;
      const status = document.getElementById('student-preview-status').textContent;
      button.textContent = status === 'PENDING' ? 'Enroll' : 'Enroll & take';
    }
  }

  document.getElementById('open-code-dialog').addEventListener('click', () => {
    codeForm.reset();
    preview.hidden = true;
    previewError.textContent = '';
    takeButton.disabled = true;
    currentPreviewCode = '';
    codeDialog.showModal();
    codeInput.focus();
  });
  codeForm.addEventListener('submit', lookupAssessment);
  codeInput.addEventListener('input', () => {
    codeInput.value = codeInput.value.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 8);
    if (currentPreviewCode !== codeInput.value) {
      preview.hidden = true;
      takeButton.disabled = true;
      previewError.textContent = '';
    }
  });
  takeButton.addEventListener('click', () => {
    if (currentPreviewAssessment?.assessment_status === 'PUBLISHED' && currentPreviewAssessment.is_available) {
      confirmTaking(currentPreviewAssessment.assessment_name, currentPreviewAssessment.assessment_timer, () => {
        if (codeDialog.open) codeDialog.close();
        return enrollFromPreview(currentPreviewCode, takeButton);
      });
      return;
    }
    enrollFromPreview(currentPreviewCode, takeButton);
  });
  confirmTakeButton.addEventListener('click', () => {
    const action = pendingTakeAction;
    pendingTakeAction = null;
    takeConfirmDialog.close();
    if (action) action();
  });
  document.querySelectorAll('[data-close-take-confirm]').forEach((button) => button.addEventListener('click', () => takeConfirmDialog.close()));
  takeConfirmDialog.addEventListener('close', () => { pendingTakeAction = null; });
  document.getElementById('student-show-more').addEventListener('click', () => loadAssessments(true));
  list.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action="take-task"]');
    if (button && !button.disabled) {
      confirmTaking(button.dataset.assessmentName, button.dataset.timer, () => takeAssessment(button.dataset.code, button));
    }
  });
  document.querySelectorAll('[data-close-code-dialog]').forEach((button) => button.addEventListener('click', () => codeDialog.close()));
  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => loadAssessments(), 250);
  });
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
})();
