'use strict';

const { randomInt } = require('node:crypto');
const TYPES = new Set(['QUIZ', 'EXAM']);
const PAGE_SIZE = 10;
const ASSESSMENT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateAssessmentCode() {
  return Array.from({ length: 8 }, () => ASSESSMENT_CODE_ALPHABET[randomInt(ASSESSMENT_CODE_ALPHABET.length)]).join('');
}

function escapeLike(value) {
  return value.replace(/[!%_]/g, (character) => `!${character}`);
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validTime(value) {
  if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) return false;
  const [hours, minutes] = value.split(':').map(Number);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

function validateAssessment(body, partial = false) {
  const errors = [];
  const values = {};
  if (!partial || Object.hasOwn(body, 'assessment_name')) {
    if (typeof body.assessment_name !== 'string' || !body.assessment_name.trim() || body.assessment_name.trim().length > 150) errors.push('Assessment name is required and must be 150 characters or fewer.');
    else values.assessment_name = body.assessment_name.trim();
  }
  if (!partial || Object.hasOwn(body, 'assessment_type')) {
    if (!TYPES.has(body.assessment_type)) errors.push('Choose QUIZ or EXAM as the assessment type.');
    else values.assessment_type = body.assessment_type;
  }
  if (!partial || Object.hasOwn(body, 'assessment_date')) {
    if (!validDate(body.assessment_date)) errors.push('Choose a valid assessment date.');
    else values.assessment_date = body.assessment_date;
  }
  if (!partial || Object.hasOwn(body, 'assessment_end_date')) {
    if (!validDate(body.assessment_end_date)) errors.push('Choose a valid assessment end date.');
    else values.assessment_end_date = body.assessment_end_date;
  }
  if (!partial || Object.hasOwn(body, 'assessment_time_start')) {
    if (body.assessment_time_start === '' || body.assessment_time_start === null || body.assessment_time_start === undefined) values.assessment_time_start = null;
    else if (!validTime(body.assessment_time_start)) errors.push('Choose a valid start time, or leave it empty.');
    else values.assessment_time_start = `${body.assessment_time_start}:00`;
  }
  if (!partial || Object.hasOwn(body, 'assessment_timer')) {
    if (body.assessment_timer === '' || body.assessment_timer === null || body.assessment_timer === undefined) values.assessment_timer = null;
    else if (!/^\d{1,4}$/.test(String(body.assessment_timer)) || Number(body.assessment_timer) < 1 || Number(body.assessment_timer) > 1440) errors.push('Assessment duration must be between 1 and 1,440 minutes, or left empty.');
    else values.assessment_timer = Number(body.assessment_timer);
  }
  if (values.assessment_date) {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (values.assessment_date < today) errors.push('Assessment start date must be today or later.');
    else if (values.assessment_date === today && values.assessment_time_start) {
      const [hours, minutes] = values.assessment_time_start.split(':').map(Number);
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes);
      if (start <= now) errors.push('Choose a start time that is in the future.');
    }
  }
  if (values.assessment_date && values.assessment_end_date && values.assessment_end_date < values.assessment_date) {
    errors.push('Assessment end date must be the same as or later than the start date.');
  }
  return { errors, values };
}

function parseId(value) {
  if (!/^\d{1,18}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function duplicateNameError(error) {
  return error.code === 'ER_DUP_ENTRY' && String(error.message).includes('uq_assessments_creator_name');
}

function duplicateCodeError(error) {
  return error.code === 'ER_DUP_ENTRY' && String(error.message).includes('uq_assessments_assessment_code');
}

function sendError(error, res, next) {
  if (duplicateNameError(error)) return res.status(409).json({ error: 'Assessment name is duplicate.', code: 'DUPLICATE_ASSESSMENT_NAME' });
  next(error);
}

function createAssessmentController(pool) {
  return {
    list: async (req, res, next) => {
      try {
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
        const offsetValue = typeof req.query.offset === 'string' ? req.query.offset : '0';
        if (search.length > 200 || !/^\d{1,8}$/.test(offsetValue)) return res.status(400).json({ error: 'Invalid search or page offset.' });
        const offset = Number(offsetValue);
        if (!Number.isSafeInteger(offset)) return res.status(400).json({ error: 'Invalid page offset.' });
        let query = "SELECT assessment_id, assessment_code, assessment_name, assessment_type, DATE_FORMAT(assessment_date, '%Y-%m-%d') AS assessment_date, DATE_FORMAT(assessment_end_date, '%Y-%m-%d') AS assessment_end_date, DATE_FORMAT(assessment_time_start, '%H:%i') AS assessment_time_start, assessment_timer, DATE_FORMAT(assessment_time_end, '%Y-%m-%dT%H:%i:%s') AS assessment_time_end, assessment_status, date_created FROM tbl_assessments WHERE assessment_created_by = ?";
        const params = [req.session.user.id];
        if (search) {
          query += " AND assessment_name LIKE ? ESCAPE '!'";
          params.push(`%${escapeLike(search)}%`);
        }
        query += ' ORDER BY date_created DESC, assessment_id DESC LIMIT ? OFFSET ?';
        params.push(PAGE_SIZE, offset);
        const [rows] = await pool.execute(query, params);
        res.set('Cache-Control', 'no-store').json({ items: rows, nextOffset: rows.length === PAGE_SIZE ? offset + rows.length : null });
      } catch (error) { sendError(error, res, next); }
    },
    create: async (req, res, next) => {
      try {
        const { errors, values } = validateAssessment(req.body || {});
        if (errors.length) return res.status(400).json({ error: errors[0], details: errors });
        const [duplicates] = await pool.execute(
          'SELECT assessment_id FROM tbl_assessments WHERE assessment_created_by = ? AND assessment_name = ? LIMIT 1',
          [req.session.user.id, values.assessment_name]
        );
        if (duplicates.length) return res.status(409).json({ error: 'Assessment name is duplicate.', code: 'DUPLICATE_ASSESSMENT_NAME' });
        let insertResult;
        for (let attempt = 0; attempt < 5; attempt += 1) {
          try {
            const [result] = await pool.execute(
              'INSERT INTO tbl_assessments (assessment_created_by, assessment_code, assessment_name, assessment_type, assessment_date, assessment_end_date, assessment_time_start, assessment_timer, assessment_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, \'PENDING\')',
              [req.session.user.id, generateAssessmentCode(), values.assessment_name, values.assessment_type, values.assessment_date, values.assessment_end_date, values.assessment_time_start, values.assessment_timer]
            );
            insertResult = result;
            break;
          } catch (error) {
            if (duplicateNameError(error)) return sendError(error, res, next);
            if (!duplicateCodeError(error) || attempt === 4) throw error;
          }
        }
        const [rows] = await pool.execute(
          "SELECT assessment_id, assessment_code, assessment_name, assessment_type, DATE_FORMAT(assessment_date, '%Y-%m-%d') AS assessment_date, DATE_FORMAT(assessment_end_date, '%Y-%m-%d') AS assessment_end_date, DATE_FORMAT(assessment_time_start, '%H:%i') AS assessment_time_start, assessment_timer, DATE_FORMAT(assessment_time_end, '%Y-%m-%dT%H:%i:%s') AS assessment_time_end, assessment_status, date_created FROM tbl_assessments WHERE assessment_id = ? AND assessment_created_by = ?",
          [insertResult.insertId, req.session.user.id]
        );
        res.status(201).json({ item: rows[0] });
      } catch (error) { sendError(error, res, next); }
    },
    update: async (req, res, next) => {
      try {
        const id = parseId(req.params.id);
        if (!id) return res.status(400).json({ error: 'Invalid assessment ID.' });
        const { errors, values } = validateAssessment(req.body || {});
        if (errors.length) return res.status(400).json({ error: errors[0], details: errors });
        const [duplicates] = await pool.execute(
          'SELECT assessment_id FROM tbl_assessments WHERE assessment_created_by = ? AND assessment_name = ? AND assessment_id <> ? LIMIT 1',
          [req.session.user.id, values.assessment_name, id]
        );
        if (duplicates.length) return res.status(409).json({ error: 'Assessment name is duplicate.', code: 'DUPLICATE_ASSESSMENT_NAME' });
        const [result] = await pool.execute(
          `UPDATE tbl_assessments SET assessment_name = ?, assessment_type = ?, assessment_date = ?, assessment_end_date = ?,
           assessment_time_start = ?, assessment_timer = ?
           WHERE assessment_id = ? AND assessment_created_by = ?`,
          [values.assessment_name, values.assessment_type, values.assessment_date, values.assessment_end_date, values.assessment_time_start, values.assessment_timer, id, req.session.user.id]
        );
        if (!result.affectedRows) {
          const [existing] = await pool.execute('SELECT assessment_id FROM tbl_assessments WHERE assessment_id = ? AND assessment_created_by = ?', [id, req.session.user.id]);
          if (!existing.length) return res.status(404).json({ error: 'Assessment not found.' });
        }
        const [rows] = await pool.execute(
          "SELECT assessment_id, assessment_code, assessment_name, assessment_type, DATE_FORMAT(assessment_date, '%Y-%m-%d') AS assessment_date, DATE_FORMAT(assessment_end_date, '%Y-%m-%d') AS assessment_end_date, DATE_FORMAT(assessment_time_start, '%H:%i') AS assessment_time_start, assessment_timer, DATE_FORMAT(assessment_time_end, '%Y-%m-%dT%H:%i:%s') AS assessment_time_end, assessment_status, date_created FROM tbl_assessments WHERE assessment_id = ? AND assessment_created_by = ?",
          [id, req.session.user.id]
        );
        res.json({ item: rows[0] });
      } catch (error) { sendError(error, res, next); }
    },
    remove: async (req, res, next) => {
      try {
        const id = parseId(req.params.id);
        if (!id) return res.status(400).json({ error: 'Invalid assessment ID.' });
        const [result] = await pool.execute('DELETE FROM tbl_assessments WHERE assessment_id = ? AND assessment_created_by = ?', [id, req.session.user.id]);
        if (!result.affectedRows) return res.status(404).json({ error: 'Assessment not found.' });
        res.sendStatus(204);
      } catch (error) { sendError(error, res, next); }
    }
  };
}

module.exports = { createAssessmentController };
