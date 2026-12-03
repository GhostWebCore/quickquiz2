'use strict';
(() => {
  const assessmentId = document.body.dataset.assessmentId;
  const csrfToken = document.body.dataset.csrfToken;
  const tbody = document.getElementById('results-rows');
  const feedback = document.getElementById('results-feedback');
  const search = document.getElementById('student-search');
  const refreshButton = document.getElementById('results-refresh');
  const exportButton = document.getElementById('results-export');
  const retakeDialog = document.getElementById('retake-confirm-dialog');
  const confirmRetakeButton = document.getElementById('confirm-allow-retake');
  const updated = document.getElementById('results-updated');
  let students = [];
  let assessment = null;
  let timer;
  let pendingRetakeButton = null;

  function addCell(row, text, className = '') {
    const cell = document.createElement('td');
    cell.textContent = text;
    if (className) cell.className = className;
    row.append(cell);
    return cell;
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
  }

  function render() {
    const query = search.value.trim().toLocaleLowerCase();
    const filtered = students.filter((student) => `${student.student_name} ${student.student_email}`.toLocaleLowerCase().includes(query));
    tbody.replaceChildren();
    if (!filtered.length) {
      const row = document.createElement('tr');
      const cell = addCell(row, students.length ? 'No students match your search.' : 'No students have enrolled in this assessment yet.', 'results-empty');
      cell.colSpan = 7;
      tbody.append(row);
    }
    for (const student of filtered) {
      const row = document.createElement('tr');
      const name = addCell(row, student.student_name, 'student-cell');
      if (student.status === 'NOT_STARTED') {
        const note = document.createElement('span');
        note.className = 'student-subline';
        note.textContent = 'Awaiting first attempt';
        name.append(note);
      }
      addCell(row, student.student_email);
      addCell(row, formatDate(student.enrolled_at));
      const status = document.createElement('span');
      status.className = `result-status ${student.status.toLowerCase().replace('_', '-')}`;
      status.textContent = student.status === 'NOT_STARTED' ? 'Not started' : student.status === 'IN_PROGRESS' || student.status === 'ONGOING' ? 'Ongoing' : 'Completed';
      const statusCell = document.createElement('td');
      statusCell.append(status);
      row.append(statusCell);
      addCell(row, student.score_earned === null || student.score_possible === null ? '—' : `${student.score_earned} / ${student.score_possible}`, student.score_earned === null ? '' : 'score-value');
      addCell(row, String(student.blur_count), 'blur-count');
      const actionCell = document.createElement('td');
      if (student.status === 'COMPLETED') {
        const releaseButton = document.createElement('button');
        releaseButton.type = 'button';
        releaseButton.className = 'result-return-button';
        releaseButton.dataset.attemptId = String(student.attempt_id);
        releaseButton.dataset.action = 'return-results';
        releaseButton.disabled = student.results_released;
        releaseButton.textContent = student.results_released ? 'Results returned' : 'Return results';
        actionCell.append(releaseButton);
        const retakeButton = document.createElement('button');
        retakeButton.type = 'button';
        retakeButton.className = 'result-return-button';
        retakeButton.dataset.attemptId = String(student.attempt_id);
        retakeButton.dataset.action = 'allow-retake';
        retakeButton.disabled = student.retake_allowed;
        retakeButton.textContent = student.retake_allowed ? 'Retake allowed' : 'Allow retake';
        actionCell.append(retakeButton);
      } else {
        actionCell.textContent = '—';
      }
      row.append(actionCell);
      tbody.append(row);
    }
  }

  function exportResults() {
    if (!assessment) return;
    const escapeXml = (value) => String(value ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    const columnName = (index) => {
      let name = '';
      for (let value = index + 1; value; value = Math.floor((value - 1) / 26)) {
        name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
      }
      return name;
    };
    const rows = [
      ['Fullname', 'Score', 'Date of Assessment', 'Assessment Name'],
      ...students.map((student) => [
        student.student_full_name,
        student.score_earned === null ? '' : Number(student.score_earned),
        assessment.assessment_date,
        assessment.assessment_name
      ])
    ];
    const worksheet = rows.map((row, rowIndex) => {
      const rowNumber = rowIndex + 1;
      const cells = row.map((value, columnIndex) => {
        const reference = `${columnName(columnIndex)}${rowNumber}`;
        if (columnIndex === 1 && rowIndex > 0 && Number.isFinite(value)) {
          return `<c r="${reference}"><v>${value}</v></c>`;
        }
        return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
      }).join('');
      return `<row r="${rowNumber}">${cells}</row>`;
    }).join('');
    const files = [
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Results" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
      ['xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${worksheet}</sheetData></worksheet>`]
    ];
    const encoder = new TextEncoder();
    const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
      let value = index;
      for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      return value >>> 0;
    });
    const checksum = (data) => {
      let value = 0xffffffff;
      for (const byte of data) value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
      return (value ^ 0xffffffff) >>> 0;
    };
    const joinBytes = (parts) => {
      const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
      let offset = 0;
      for (const part of parts) { result.set(part, offset); offset += part.length; }
      return result;
    };
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    for (const [path, content] of files) {
      const pathBytes = encoder.encode(path);
      const data = encoder.encode(content);
      const crc = checksum(data);
      const local = new Uint8Array(30 + pathBytes.length);
      const localView = new DataView(local.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true);
      localView.setUint16(10, 0, true);
      localView.setUint16(12, 0x21, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, data.length, true);
      localView.setUint32(22, data.length, true);
      localView.setUint16(26, pathBytes.length, true);
      localView.setUint16(28, 0, true);
      local.set(pathBytes, 30);
      localParts.push(local, data);

      const central = new Uint8Array(46 + pathBytes.length);
      const centralView = new DataView(central.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint16(10, 0, true);
      centralView.setUint16(12, 0, true);
      centralView.setUint16(14, 0x21, true);
      centralView.setUint32(16, crc, true);
      centralView.setUint32(20, data.length, true);
      centralView.setUint32(24, data.length, true);
      centralView.setUint16(28, pathBytes.length, true);
      centralView.setUint16(30, 0, true);
      centralView.setUint16(32, 0, true);
      centralView.setUint16(34, 0, true);
      centralView.setUint16(36, 0, true);
      centralView.setUint32(38, 0, true);
      centralView.setUint32(42, offset, true);
      central.set(pathBytes, 46);
      centralParts.push(central);
      offset += local.length + data.length;
    }
    const centralDirectory = joinBytes(centralParts);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, files.length, true);
    endView.setUint16(10, files.length, true);
    endView.setUint32(12, centralDirectory.length, true);
    endView.setUint32(16, offset, true);
    const xlsx = joinBytes([...localParts, centralDirectory, end]);
    const blobUrl = URL.createObjectURL(new Blob([xlsx], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const link = document.createElement('a');
    const filename = String(assessment.assessment_name || 'assessment-results')
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
    link.href = blobUrl;
    link.download = `${filename || 'assessment-results'}-results.xlsx`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  }

  async function returnResult(button) {
    button.disabled = true;
    button.textContent = 'Returning…';
    try {
      const response = await fetch(`/api/assessments/${encodeURIComponent(assessmentId)}/attempts/${encodeURIComponent(button.dataset.attemptId)}/return`, {
        method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: '{}', cache: 'no-store'
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not return this result.');
      const student = students.find((item) => String(item.attempt_id) === button.dataset.attemptId);
      if (student) student.results_released = true;
      render();
      feedback.classList.remove('is-error');
      feedback.textContent = 'Score and response returned to the student.';
      window.setTimeout(() => { if (feedback.textContent === 'Score and response returned to the student.') feedback.textContent = ''; }, 3000);
    } catch (error) {
      feedback.textContent = error.message || 'Could not return this result.';
      feedback.classList.add('is-error');
      button.disabled = false;
      button.textContent = 'Return results';
    }
  }

  async function allowRetake(button) {
    button.disabled = true;
    button.textContent = 'Allowing...';
    try {
      const response = await fetch(`/api/assessments/${encodeURIComponent(assessmentId)}/attempts/${encodeURIComponent(button.dataset.attemptId)}/allow-retake`, {
        method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: '{}', cache: 'no-store'
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not allow a retake.');
      const student = students.find((item) => String(item.attempt_id) === button.dataset.attemptId);
      if (student) student.retake_allowed = true;
      render();
      feedback.classList.remove('is-error');
      feedback.textContent = 'Retake allowed. The student can take this assessment again while it is open.';
    } catch (error) {
      feedback.textContent = error.message || 'Could not allow a retake.';
      feedback.classList.add('is-error');
      button.disabled = false;
      button.textContent = 'Allow retake';
    }
  }

  async function loadResults() {
    refreshButton.disabled = true;
    try {
      const response = await fetch(`/api/assessments/${encodeURIComponent(assessmentId)}/results`, { credentials: 'same-origin', headers: { Accept: 'application/json' }, cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401 && result.redirect) window.location.assign(result.redirect);
        throw new Error(result.error || 'Could not load results.');
      }
      students = result.students;
      assessment = result.assessment;
      exportButton.disabled = false;
      const counts = { ONGOING: 0, COMPLETED: 0, NOT_STARTED: 0 };
      for (const student of students) counts[student.status] = (counts[student.status] || 0) + 1;
      document.getElementById('count-enrolled').textContent = String(students.length);
      document.getElementById('count-ongoing').textContent = String(counts.ONGOING);
      document.getElementById('count-completed').textContent = String(counts.COMPLETED);
      document.getElementById('count-not-started').textContent = String(counts.NOT_STARTED);
      updated.textContent = `Updated ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date())}`;
      feedback.textContent = '';
      feedback.classList.remove('is-error');
      render();
    } catch (error) {
      feedback.textContent = error.message || 'Could not load results.';
      feedback.classList.add('is-error');
    } finally {
      refreshButton.disabled = false;
    }
  }

  search.addEventListener('input', render);
  tbody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-attempt-id]');
    if (!button || button.disabled) return;
    if (button.dataset.action === 'allow-retake') {
      pendingRetakeButton = button;
      retakeDialog.showModal();
    }
    else returnResult(button);
  });
  confirmRetakeButton.addEventListener('click', () => {
    const button = pendingRetakeButton;
    pendingRetakeButton = null;
    retakeDialog.close();
    if (button && !button.disabled) allowRetake(button);
  });
  document.querySelectorAll('[data-close-retake-confirm]').forEach((button) => button.addEventListener('click', () => retakeDialog.close()));
  retakeDialog.addEventListener('close', () => { pendingRetakeButton = null; });
  refreshButton.addEventListener('click', loadResults);
  exportButton.addEventListener('click', exportResults);
  loadResults();
  timer = window.setInterval(() => { if (!document.hidden) loadResults(); }, 15000);
  window.addEventListener('pagehide', () => window.clearInterval(timer), { once: true });
})();
