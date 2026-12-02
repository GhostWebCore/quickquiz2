'use strict';

const userDialog = document.querySelector('#admin-user-dialog');

if (userDialog) {
  const openButton = document.querySelector('[data-open-user-dialog]');
  const roleSelect = userDialog.querySelector('[data-user-role]');
  const studentIdField = userDialog.querySelector('[data-student-id-field]');

  function syncStudentIdField() {
    if (!roleSelect || !studentIdField) return;
    const studentIdInput = studentIdField.querySelector('input');
    const isStudent = roleSelect.value === 'student';
    studentIdField.hidden = !isStudent;
    studentIdInput.disabled = !isStudent;
    studentIdInput.required = isStudent;
  }

  openButton?.addEventListener('click', () => userDialog.showModal());
  roleSelect?.addEventListener('change', syncStudentIdField);
  syncStudentIdField();

  userDialog.querySelectorAll('[data-close-user-dialog]').forEach((button) => {
    button.addEventListener('click', () => userDialog.close());
  });

  userDialog.addEventListener('click', (event) => {
    if (event.target === userDialog) userDialog.close();
  });

  const copyButton = userDialog.querySelector('[data-copy-password]');
  copyButton?.addEventListener('click', async () => {
    const password = userDialog.querySelector('#temporary-password')?.textContent?.trim();
    const feedback = userDialog.querySelector('[data-copy-feedback]');
    if (!password || !feedback) return;
    try {
      await navigator.clipboard.writeText(password);
      feedback.textContent = 'Temporary password copied.';
    } catch {
      feedback.textContent = 'Copy failed. Select and copy the password manually.';
    }
  });

  if (userDialog.dataset.autoOpen === 'true') userDialog.showModal();
}

const importDialog = document.querySelector('#admin-user-import-dialog');
if (importDialog) {
  const openImportButton = document.querySelector('[data-open-import-dialog]');
  const importForm = importDialog.querySelector('#admin-user-import-form');
  const fileInput = importDialog.querySelector('[data-csv-file]');
  const feedback = importDialog.querySelector('[data-import-feedback]');
  const submitButton = importDialog.querySelector('[data-submit-import]');

  openImportButton?.addEventListener('click', () => importDialog.showModal());
  importDialog.querySelectorAll('[data-close-import-dialog]').forEach((button) => {
    button.addEventListener('click', () => importDialog.close());
  });
  importDialog.addEventListener('click', (event) => {
    if (event.target === importDialog) importDialog.close();
  });

  importForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = fileInput?.files?.[0];
    if (!file) {
      feedback.textContent = 'Choose a CSV file to import.';
      return;
    }
    if (file.size > 1024 * 1024) {
      feedback.textContent = 'The CSV file must be 1 MB or smaller.';
      return;
    }

    submitButton.disabled = true;
    feedback.classList.remove('is-success');
    feedback.textContent = 'Validating and importing users…';
    try {
      const response = await fetch('/admin/users/import-csv', {
        method: 'POST',
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'X-CSRF-Token': document.body.dataset.csrfToken
        },
        body: await file.text()
      });
      const result = await response.json();
      if (!response.ok) {
        feedback.textContent = [result.error || 'The CSV could not be imported.', ...(result.errors || [])].join('\n');
        return;
      }
      feedback.classList.add('is-success');
      feedback.textContent = `${result.message} Imported: ${result.imported}. Skipped: ${result.skipped}.`;
      if (result.imported > 0) window.setTimeout(() => window.location.reload(), 1800);
    } catch {
      feedback.textContent = 'The import request could not be completed. Check your connection and try again.';
    } finally {
      submitButton.disabled = false;
    }
  });
}

const editDialog = document.querySelector('#admin-user-edit-dialog');
const resetDialog = document.querySelector('#admin-user-reset-dialog');
const deleteDialog = document.querySelector('#admin-user-delete-dialog');
const forceDeleteDialog = document.querySelector('#admin-user-force-delete-dialog');

document.querySelectorAll('[data-close-admin-dialog]').forEach((button) => {
  button.addEventListener('click', () => button.closest('dialog')?.close());
});

for (const dialog of [editDialog, resetDialog, deleteDialog, forceDeleteDialog]) {
  dialog?.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function syncEditStudentId() {
  const select = editDialog?.querySelector('[data-edit-role]');
  const field = editDialog?.querySelector('[data-edit-student-id-field]');
  if (!select || !field) return;
  const input = field.querySelector('input');
  const isStudent = select.value === 'student';
  field.hidden = !isStudent;
  input.disabled = !isStudent;
  input.required = isStudent;
}

const editForm = editDialog?.querySelector('[data-edit-user-form]');
editDialog?.querySelector('[data-edit-role]')?.addEventListener('change', syncEditStudentId);
document.querySelectorAll('[data-edit-user]').forEach((button) => {
  button.addEventListener('click', () => {
    if (!editForm || !editDialog) return;
    editForm.action = `/admin/users/${encodeURIComponent(button.dataset.userId)}/edit`;
    editForm.elements.namedItem('firstName').value = button.dataset.firstName || '';
    editForm.elements.namedItem('middleName').value = button.dataset.middleName || '';
    editForm.elements.namedItem('lastName').value = button.dataset.lastName || '';
    editForm.elements.namedItem('email').value = button.dataset.email || '';
    editForm.elements.namedItem('role').value = button.dataset.role || 'student';
    editForm.elements.namedItem('studentId').value = button.dataset.studentId || '';
    editForm.elements.namedItem('birthday').value = button.dataset.birthday || '';
    editForm.elements.namedItem('contact').value = button.dataset.contact || '';
    syncEditStudentId();
    editDialog.showModal();
  });
});
if (editDialog?.dataset.autoOpen === 'true') {
  syncEditStudentId();
  editDialog.showModal();
}

document.querySelectorAll('[data-reset-user]').forEach((button) => {
  button.addEventListener('click', () => {
    const form = resetDialog?.querySelector('[data-reset-user-form]');
    if (!form || !resetDialog) return;
    form.action = `/admin/users/${encodeURIComponent(button.dataset.userId)}/reset-password`;
    resetDialog.querySelector('[data-reset-user-name]').textContent = button.dataset.userName || 'this user';
    resetDialog.showModal();
  });
});

document.querySelectorAll('[data-delete-user]').forEach((button) => {
  button.addEventListener('click', () => {
    const form = deleteDialog?.querySelector('[data-delete-user-form]');
    if (!form || !deleteDialog) return;
    form.action = `/admin/users/${encodeURIComponent(button.dataset.userId)}/delete`;
    deleteDialog.querySelector('[data-delete-user-name]').textContent = button.dataset.userName || 'this user';
    deleteDialog.showModal();
  });
});

const forceCheck = forceDeleteDialog?.querySelector('[data-force-delete-check]');
const forceSubmit = forceDeleteDialog?.querySelector('[data-force-delete-submit]');
forceCheck?.addEventListener('change', () => { forceSubmit.disabled = !forceCheck.checked; });
if (forceDeleteDialog?.dataset.autoOpen === 'true') forceDeleteDialog.showModal();
