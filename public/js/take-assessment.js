'use strict';
(() => {
  const page = document.body;
  const assessmentId = page.dataset.assessmentId;
  const csrfToken = page.dataset.csrfToken;
  const feedback = document.getElementById('take-feedback');
  const questionPanel = document.getElementById('take-question');
  const answerForm = document.getElementById('take-answer-form');
  const actions = document.getElementById('take-actions');
  const previousButton = document.getElementById('take-back-question');
  const nextButton = document.getElementById('take-next-question');
  const submitButton = document.getElementById('take-submit');
  const saveState = document.getElementById('take-save-state');
  const submitDialog = document.getElementById('take-submit-dialog');
  const confirmSubmit = document.getElementById('take-confirm-submit');
  const submitError = document.getElementById('take-submit-error');
  const timerWrap = document.getElementById('take-timer-wrap');
  const timerText = document.getElementById('take-timer');
  const progressWrap = document.getElementById('take-progress-wrap');
  const progress = document.getElementById('take-progress');
  const progressFill = document.getElementById('take-progress-fill');
  let attemptId = null;
  let attemptToken = null;
  let questions = [];
  let currentIndex = 0;
  let remainingSeconds = null;
  let attemptDeadlineMs = null;
  let countdownInterval = null;
  let submissionStarted = false;
  let autoSubmitStarted = false;
  let focusLost = false;
  let reloadOnFocus = false;
  let pendingBlurType = null;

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
    let result = {};
    try { result = await response.json(); } catch { /* Use the default request message. */ }
    if (response.status === 401 && result.redirect) window.location.assign(result.redirect);
    if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
    return result;
  }

  function setFeedback(message, kind = '') {
    feedback.className = `take-feedback${kind ? ` is-${kind}` : ''}`;
    feedback.textContent = message;
    feedback.hidden = false;
  }

  function showFinished() {
    window.clearInterval(countdownInterval);
    if (submitDialog.open) submitDialog.close();
    window.location.replace(`/view_score/${encodeURIComponent(assessmentId)}`);
  }

  function displayQuestion() {
    const question = questions[currentIndex];
    if (!question) return;
    document.getElementById('take-section').textContent = question.section_title || 'Questions';
    document.getElementById('take-points').textContent = `${question.question_points} ${question.question_points === 1 ? 'point' : 'points'}`;
    document.getElementById('take-question-text').textContent = question.question_text;
    saveState.textContent = 'Answers sync when you submit';
    saveState.classList.remove('is-error');
    answerForm.replaceChildren();

    if (question.question_type === 'MULTIPLE_CHOICE' || question.question_type === 'TRUE_FALSE') {
      const options = question.question_type === 'TRUE_FALSE' ? ['True', 'False'] : question.question_options;
      for (const [index, option] of options.entries()) {
        const label = document.createElement('label');
        label.className = 'take-answer-choice';
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'answer';
        input.value = option;
        input.checked = question.answer === option;
        input.id = `answer-option-${index}`;
        input.disabled = submissionStarted;
        const text = document.createElement('span');
        text.textContent = option;
        label.append(input, text);
        answerForm.append(label);
      }
    } else {
      const input = document.createElement('textarea');
      input.className = 'take-answer-input';
      input.name = 'answer';
      input.maxLength = 2000;
      input.placeholder = 'Type your answer here…';
      input.value = question.answer || '';
      input.disabled = submissionStarted;
      input.setAttribute('aria-label', 'Your answer');
      answerForm.append(input);
    }

    const position = currentIndex + 1;
    const percent = Math.round((position / questions.length) * 100);
    document.getElementById('take-progress-label').textContent = `Question ${position} of ${questions.length}`;
    document.getElementById('take-progress-percent').textContent = `${percent}%`;
    progress.setAttribute('aria-valuenow', String(percent));
    progressFill.style.width = `${percent}%`;
    previousButton.disabled = currentIndex === 0 || submissionStarted;
    nextButton.disabled = currentIndex === questions.length - 1 || submissionStarted;
    nextButton.hidden = currentIndex === questions.length - 1;
    submitButton.hidden = currentIndex !== questions.length - 1;
    document.getElementById('take-submit-description').textContent = `You have answered ${questions.filter((item) => item.answer.trim()).length} of ${questions.length} questions. You can’t change your answers after submitting.`;
  }

  function answerFromForm() {
    const selected = answerForm.querySelector('input[name="answer"]:checked');
    if (selected) return selected.value;
    return answerForm.querySelector('textarea[name="answer"]')?.value ?? '';
  }

  function updateAnswer() {
    const question = questions[currentIndex];
    if (!question || submissionStarted) return;
    question.answer = answerFromForm();
    saveState.textContent = 'Answers sync when you submit';
    saveState.classList.remove('is-error');
  }

  function changeQuestion(direction) {
    updateAnswer();
    currentIndex += direction;
    displayQuestion();
  }

  function formatRemaining(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    return hours > 0
      ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function beginCountdown(seconds, showTimer) {
    if (seconds === null || seconds === undefined) return;
    remainingSeconds = Math.max(0, Number(seconds));
    attemptDeadlineMs = Date.now() + remainingSeconds * 1000;
    timerWrap.hidden = !showTimer;
    const tick = () => {
      remainingSeconds = Math.max(0, Math.ceil((attemptDeadlineMs - Date.now()) / 1000));
      timerText.textContent = formatRemaining(remainingSeconds);
      timerWrap.classList.toggle('is-urgent', remainingSeconds <= 60);
      if (remainingSeconds <= 0) {
        window.clearInterval(countdownInterval);
        autoSubmit();
      }
    };
    tick();
    if (!autoSubmitStarted) countdownInterval = window.setInterval(tick, 1000);
  }

  async function submitAttempt(automatic = false) {
    if (submissionStarted || !attemptId) return;
    updateAnswer();
    submissionStarted = true;
    if (automatic) {
      setFeedback('Time is up. Submitting your answers…');
      submitDialog.close();
    } else {
      confirmSubmit.disabled = true;
      confirmSubmit.textContent = 'Submitting…';
      submitError.textContent = '';
    }
    answerForm.querySelectorAll('input, textarea').forEach((input) => { input.disabled = true; });
    previousButton.disabled = true;
    nextButton.disabled = true;
    submitButton.disabled = true;
    try {
      await api(`/api/student/attempts/${attemptId}/submit`, 'POST', {
        attempt_token: attemptToken,
        answers: questions.map((question) => ({ question_id: question.question_id, answer: question.answer }))
      });
      showFinished();
    } catch (error) {
      submissionStarted = false;
      if (automatic) {
        setFeedback(`${error.message} Retrying automatic submission…`, 'error');
        window.setTimeout(() => {
          autoSubmitStarted = false;
          autoSubmit();
        }, 2000);
        return;
      }
      answerForm.querySelectorAll('input, textarea').forEach((input) => { input.disabled = false; });
      previousButton.disabled = currentIndex === 0;
      nextButton.disabled = currentIndex === questions.length - 1;
      submitButton.disabled = false;
      submitError.textContent = error.message;
    } finally {
      confirmSubmit.disabled = false;
      confirmSubmit.textContent = 'Submit assessment';
    }
  }

  function autoSubmit() {
    if (autoSubmitStarted || submissionStarted || focusLost) return;
    autoSubmitStarted = true;
    submitAttempt(true);
  }

  async function loadAttempt() {
    try {
      const result = await api(`/api/student/assessments/${assessmentId}/attempt`);
      if (result.submitted) {
        questions = [];
        attemptId = null;
        showFinished();
        return;
      }
      attemptId = result.attempt_id;
      attemptToken = result.attempt_token;
      if (pendingBlurType) {
        sendBlurEvent(pendingBlurType);
        pendingBlurType = null;
      }
      questions = result.questions;
      if (!questions.length) {
        setFeedback('This assessment does not have any questions yet.', 'error');
        return;
      }
      feedback.hidden = true;
      questionPanel.hidden = false;
      actions.hidden = false;
      progressWrap.hidden = false;
      displayQuestion();
      beginCountdown(result.remaining_seconds, Boolean(result.assessment.assessment_timer));
    } catch (error) {
      setFeedback(error.message || 'Could not load this assessment.', 'error');
      const link = document.createElement('a');
      link.href = '/student_page';
      link.textContent = 'Return to my assessments';
      feedback.append(document.createElement('br'), link);
    }
  }

  function sendBlurEvent(eventType) {
    if (!attemptId) {
      pendingBlurType = eventType;
      return;
    }
    fetch(`/api/student/attempts/${attemptId}/blur`, {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ event_type: eventType })
    }).catch(() => {});
  }

  function captureBlur(eventType) {
    if (focusLost || submissionStarted) return;
    focusLost = true;
    reloadOnFocus = true;
    questions.forEach((question) => { question.answer = ''; });
    window.clearInterval(countdownInterval);
    saveState.textContent = 'Assessment paused. Returning will refresh your attempt.';
    sendBlurEvent(eventType);
  }

  function refreshAfterFocusLoss() {
    if (!reloadOnFocus || document.hidden || submissionStarted) return;
    reloadOnFocus = false;
    window.location.reload();
  }

  answerForm.addEventListener('input', updateAnswer);
  answerForm.addEventListener('change', updateAnswer);
  previousButton.addEventListener('click', () => changeQuestion(-1));
  nextButton.addEventListener('click', () => changeQuestion(1));
  submitButton.addEventListener('click', () => {
    const unanswered = questions.filter((question) => !question.answer.trim()).length;
    document.getElementById('take-submit-description').textContent = unanswered
      ? `${unanswered} question${unanswered === 1 ? ' is' : 's are'} unanswered. You can still submit, but you can’t change answers afterward.`
      : 'You have answered every question. You can’t change your answers after submitting.';
    submitError.textContent = '';
    submitDialog.showModal();
  });
  confirmSubmit.addEventListener('click', () => submitAttempt(false));
  document.querySelectorAll('[data-close-submit]').forEach((button) => button.addEventListener('click', () => submitDialog.close()));
  window.addEventListener('blur', () => captureBlur('WINDOW_BLUR'));
  window.addEventListener('focus', refreshAfterFocusLoss);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) captureBlur('DOCUMENT_HIDDEN');
    else refreshAfterFocusLoss();
  });

  loadAttempt();
})();
