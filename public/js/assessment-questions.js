'use strict';
(() => {
  const page = document.body;
  const assessmentId = page.dataset.assessmentId;
  const csrfToken = page.dataset.csrfToken;
  const sectionList = document.getElementById('question-sections');
  const shuffleToggle = document.getElementById('shuffle-questions');
  const feedback = document.getElementById('questions-feedback');
  const summary = document.getElementById('questions-summary');
  const dialog = document.getElementById('question-dialog');
  const sectionDialog = document.getElementById('section-dialog');
  const sectionForm = document.getElementById('section-form');
  const confirmDialog = document.getElementById('action-confirm-dialog');
  const form = document.getElementById('question-form');
  const typeSelect = document.getElementById('question-type');
  const optionsField = document.getElementById('question-options-field');
  const optionsInput = document.getElementById('question-options');
  const answerLabel = document.querySelector('#question-answer-field label');
  const saveButton = document.getElementById('question-save');
  const errorOutput = document.getElementById('question-error');
  const toast = document.getElementById('questions-toast');
  let sections = [];
  let questions = [];
  let editingId = null;
  let editingSectionId = null;
  let pendingDelete = null;
  let toastTimeout;

  function showToast(message, isError = false) {
    window.clearTimeout(toastTimeout);
    toast.textContent = message;
    toast.classList.toggle('is-error', isError);
    toast.classList.add('is-visible');
    toastTimeout = window.setTimeout(() => toast.classList.remove('is-visible'), 3500);
  }

  async function api(path, method = 'GET', payload) {
    const headers = { Accept: 'application/json' };
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
    const response = await fetch(path, { method, credentials: 'same-origin', headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
    if (response.status === 204) return {};
    const data = await response.json();
    if (response.status === 401 && data.redirect) window.location.assign(data.redirect);
    if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
    return data;
  }

  function typeName(type) {
    return ({ MULTIPLE_CHOICE: 'Multiple Choice', TRUE_FALSE: 'True or False', IDENTIFICATION: 'Identification' })[type] || type;
  }

  function button(label, action, id, extraClass = '') {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = `question-action ${extraClass}`.trim();
    element.textContent = label;
    element.dataset.action = action;
    element.dataset.id = String(id);
    return element;
  }

  function moveButton(kind, direction, id, disabled) {
    const isUp = direction === 'up';
    const element = button(isUp ? '↑' : '↓', `move-${kind}-${direction}`, id, 'move-order-button');
    element.disabled = disabled;
    element.title = `Move ${kind} ${direction}`;
    element.setAttribute('aria-label', `Move ${kind} ${direction}`);
    return element;
  }

  function renderQuestion(question, index, count) {
    const article = document.createElement('article');
    article.className = 'question-item';
    const content = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = question.question_text;
    const meta = document.createElement('div');
    meta.className = 'question-item-meta';
    for (const value of [typeName(question.question_type), `${Number(question.question_points).toLocaleString(undefined, { maximumFractionDigits: 2 })} point${Number(question.question_points) === 1 ? '' : 's'}`]) {
      const badge = document.createElement('span');
      badge.textContent = value;
      meta.append(badge);
    }
    const answer = document.createElement('p');
    answer.className = 'question-answer-preview';
    answer.textContent = `Answer key: ${question.answer_key}`;
    content.append(title, meta, answer);
    const actions = document.createElement('div');
    actions.className = 'question-actions';
    actions.append(
      moveButton('question', 'up', question.question_id, index === 0),
      moveButton('question', 'down', question.question_id, index === count - 1),
      button('Edit', 'edit-question', question.question_id),
      button('Delete', 'delete-question', question.question_id, 'delete')
    );
    article.append(content, actions);
    return article;
  }

  function render() {
    let totalPoints = 0;
    for (const question of questions) totalPoints += Number(question.question_points);
    summary.textContent = `${questions.length} question${questions.length === 1 ? '' : 's'} · ${totalPoints.toLocaleString(undefined, { maximumFractionDigits: 2 })} total points`;
    const fragment = document.createDocumentFragment();
    for (let sectionIndex = 0; sectionIndex < sections.length; sectionIndex += 1) {
      const section = sections[sectionIndex];
      const sectionQuestions = questions.filter((question) => Number(question.section_id) === Number(section.section_id));
      const sectionPoints = sectionQuestions.reduce((sum, question) => sum + Number(question.question_points), 0);
      const card = document.createElement('section');
      card.className = 'question-section';
      const heading = document.createElement('header');
      heading.className = 'question-section-heading';
      const titleBlock = document.createElement('div');
      const title = document.createElement('h2');
      title.textContent = section.section_title;
      const meta = document.createElement('p');
      meta.className = 'section-meta';
      meta.textContent = `${sectionQuestions.length} question${sectionQuestions.length === 1 ? '' : 's'} · ${sectionPoints.toLocaleString(undefined, { maximumFractionDigits: 2 })} points`;
      titleBlock.append(title, meta);
      if (section.section_description) {
        const description = document.createElement('p');
        description.className = 'section-description';
        description.textContent = section.section_description;
        titleBlock.append(description);
      }
      const sectionActions = document.createElement('div');
      sectionActions.className = 'section-actions';
      sectionActions.append(
        moveButton('section', 'up', section.section_id, sectionIndex === 0),
        moveButton('section', 'down', section.section_id, sectionIndex === sections.length - 1),
        button('Rename part', 'rename-section', section.section_id),
        button('Delete part', 'delete-section', section.section_id, 'delete')
      );
      heading.append(titleBlock, sectionActions);
      const content = document.createElement('div');
      content.className = 'question-section-body';
      if (sectionQuestions.length) sectionQuestions.forEach((question, index) => content.append(renderQuestion(question, index, sectionQuestions.length)));
      else {
        const empty = document.createElement('p');
        empty.className = 'question-empty';
        empty.textContent = 'No questions in this part yet.';
        content.append(empty);
      }
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'question-add-button';
      add.textContent = '＋ Add question to this part';
      add.dataset.action = 'add-question';
      add.dataset.id = String(section.section_id);
      content.append(add);
      card.append(heading, content);
      fragment.append(card);
    }
    sectionList.replaceChildren(fragment);
    sectionList.setAttribute('aria-busy', 'false');
    feedback.textContent = sections.length ? '' : 'No parts yet. Add a part to start writing questions.';
  }

  async function load() {
    sectionList.setAttribute('aria-busy', 'true');
    feedback.textContent = 'Loading questions…';
    try {
      const data = await api(`/api/assessments/${assessmentId}/questions`);
      sections = data.sections;
      questions = data.questions;
      document.getElementById('assessment-title').textContent = data.assessment.assessment_name;
      shuffleToggle.checked = Boolean(data.assessment.assessment_shuffle_questions);
      render();
    } catch (error) {
      sectionList.setAttribute('aria-busy', 'false');
      feedback.textContent = error.message;
      feedback.classList.add('is-error');
    }
  }

  function setAnswerInput(type, selected = '') {
    let input;
    if (type === 'IDENTIFICATION') {
      answerLabel.textContent = 'Answer key';
      input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 2000;
      input.placeholder = 'Enter the correct answer';
      input.value = selected;
    } else {
      input = document.createElement('select');
      const choices = type === 'TRUE_FALSE' ? ['True', 'False'] : optionsInput.value.split(/\r?\n/).map((option) => option.trim()).filter(Boolean);
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = type === 'TRUE_FALSE' ? 'Choose the correct answer' : 'Choose the correct choice';
      input.append(placeholder);
      for (const choice of choices) {
        const option = document.createElement('option');
        option.value = choice;
        option.textContent = choice;
        input.append(option);
      }
      input.value = selected;
      answerLabel.textContent = 'Answer key';
    }
    input.id = 'question-answer';
    input.className = 'form-control';
    input.required = true;
    document.getElementById('question-answer').replaceWith(input);
  }

  function updateTypeControls(selected = '') {
    const type = typeSelect.value;
    optionsField.hidden = type !== 'MULTIPLE_CHOICE';
    setAnswerInput(type, selected);
  }

  function openQuestion(sectionId, question = null) {
    editingId = question ? question.question_id : null;
    const sectionSelect = document.getElementById('question-section');
    sectionSelect.replaceChildren(...sections.map((section) => {
      const option = document.createElement('option');
      option.value = section.section_id;
      option.textContent = section.section_title;
      return option;
    }));
    sectionSelect.value = String(question ? question.section_id : sectionId);
    typeSelect.value = question?.question_type || 'MULTIPLE_CHOICE';
    document.getElementById('question-text').value = question?.question_text || '';
    document.getElementById('question-points').value = question?.question_points ?? 1;
    optionsInput.value = question?.question_options?.join('\n') || '';
    updateTypeControls(question?.answer_key || '');
    document.getElementById('question-dialog-title').textContent = editingId ? 'Edit question' : 'Add question';
    saveButton.textContent = editingId ? 'Save changes' : 'Add question';
    errorOutput.textContent = '';
    dialog.showModal();
    document.getElementById('question-text').focus();
  }

  function openSection(section = null) {
    editingSectionId = section ? Number(section.section_id) : null;
    document.getElementById('section-dialog-title').textContent = editingSectionId ? 'Rename part' : 'Add a part';
    document.getElementById('section-title').value = section?.section_title || `Part ${sections.length + 1}`;
    document.getElementById('section-description').value = section?.section_description || '';
    document.getElementById('section-save').textContent = editingSectionId ? 'Save changes' : 'Add part';
    document.getElementById('section-error').textContent = '';
    sectionDialog.showModal();
    document.getElementById('section-title').focus();
  }

  function requestDelete(type, id) {
    pendingDelete = { type, id };
    const isQuestion = type === 'question';
    document.getElementById('action-confirm-title').textContent = isQuestion ? 'Delete question?' : 'Delete part?';
    document.getElementById('action-confirm-description').textContent = isQuestion
      ? 'This question will be permanently removed. This action cannot be undone.'
      : 'Only an empty part can be deleted. Move or delete its questions first.';
    document.getElementById('action-confirm-error').textContent = '';
    document.getElementById('action-confirm-button').textContent = isQuestion ? 'Delete question' : 'Delete part';
    confirmDialog.showModal();
  }

  async function handleClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const id = Number(target.dataset.id);
    try {
      if (target.dataset.action === 'add-question') openQuestion(id);
      if (target.dataset.action === 'edit-question') openQuestion(null, questions.find((question) => Number(question.question_id) === id));
      if (target.dataset.action === 'delete-question') requestDelete('question', id);
      if (target.dataset.action === 'rename-section') {
        const section = sections.find((item) => Number(item.section_id) === id);
        if (section) openSection(section);
      }
      if (target.dataset.action === 'delete-section') requestDelete('section', id);
      if (target.dataset.action.startsWith('move-')) {
        const [, kind, direction] = target.dataset.action.split('-');
        const endpoint = kind === 'section'
          ? `/api/assessments/${assessmentId}/sections/${id}/move`
          : `/api/assessments/${assessmentId}/questions/${id}/move`;
        await api(endpoint, 'POST', { direction });
        await load();
        showToast(`${kind === 'section' ? 'Part' : 'Question'} moved ${direction}.`);
      }
    } catch (error) { showToast(error.message, true); }
  }

  async function submitSection(event) {
    event.preventDefault();
    if (!sectionForm.reportValidity()) return;
    const title = document.getElementById('section-title').value.trim();
    const buttonElement = document.getElementById('section-save');
    buttonElement.disabled = true;
    document.getElementById('section-error').textContent = '';
    try {
      const path = `/api/assessments/${assessmentId}/sections${editingSectionId ? `/${editingSectionId}` : ''}`;
      const section_description = document.getElementById('section-description').value.trim();
      await api(path, editingSectionId ? 'PUT' : 'POST', { section_title: title, section_description });
      sectionDialog.close();
      await load();
      showToast(editingSectionId ? 'Part renamed.' : 'Part added.');
    } catch (error) { document.getElementById('section-error').textContent = error.message; }
    finally { buttonElement.disabled = false; }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    const { type, id } = pendingDelete;
    const buttonElement = document.getElementById('action-confirm-button');
    buttonElement.disabled = true;
    document.getElementById('action-confirm-error').textContent = '';
    try {
      const path = type === 'question'
        ? `/api/assessments/${assessmentId}/questions/${id}`
        : `/api/assessments/${assessmentId}/sections/${id}`;
      await api(path, 'DELETE');
      confirmDialog.close();
      pendingDelete = null;
      await load();
      showToast(type === 'question' ? 'Question deleted.' : 'Part deleted.');
    } catch (error) { document.getElementById('action-confirm-error').textContent = error.message; }
    finally { buttonElement.disabled = false; }
  }

  async function submitQuestion(event) {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const payload = {
      section_id: document.getElementById('question-section').value,
      question_type: typeSelect.value,
      question_text: document.getElementById('question-text').value,
      question_points: document.getElementById('question-points').value,
      question_options: typeSelect.value === 'MULTIPLE_CHOICE' ? optionsInput.value.split(/\r?\n/).map((choice) => choice.trim()).filter(Boolean) : [],
      answer_key: document.getElementById('question-answer').value
    };
    saveButton.disabled = true;
    errorOutput.textContent = '';
    try {
      await api(`/api/assessments/${assessmentId}/questions${editingId ? `/${editingId}` : ''}`, editingId ? 'PUT' : 'POST', payload);
      dialog.close();
      await load();
      showToast(editingId ? 'Question updated.' : 'Question added.');
    } catch (error) { errorOutput.textContent = error.message; }
    finally { saveButton.disabled = false; }
  }

  document.getElementById('add-section').addEventListener('click', () => openSection());
  shuffleToggle.addEventListener('change', async () => {
    const value = shuffleToggle.checked;
    shuffleToggle.disabled = true;
    try {
      await api(`/api/assessments/${assessmentId}/shuffle`, 'PATCH', { shuffle_questions: value });
      showToast(value ? 'Question shuffling enabled.' : 'Question shuffling disabled.');
    } catch (error) {
      shuffleToggle.checked = !value;
      showToast(error.message, true);
    } finally { shuffleToggle.disabled = false; }
  });
  sectionList.addEventListener('click', handleClick);
  typeSelect.addEventListener('change', () => updateTypeControls());
  optionsInput.addEventListener('input', () => {
    if (typeSelect.value === 'MULTIPLE_CHOICE') {
      const current = document.getElementById('question-answer').value;
      updateTypeControls(current);
    }
  });
  form.addEventListener('submit', submitQuestion);
  sectionForm.addEventListener('submit', submitSection);
  document.getElementById('action-confirm-button').addEventListener('click', confirmDelete);
  document.querySelectorAll('[data-close-question]').forEach((buttonElement) => buttonElement.addEventListener('click', () => dialog.close()));
  document.querySelectorAll('[data-close-section]').forEach((buttonElement) => buttonElement.addEventListener('click', () => sectionDialog.close()));
  document.querySelectorAll('[data-close-confirm]').forEach((buttonElement) => buttonElement.addEventListener('click', () => confirmDialog.close()));
  load();
})();
