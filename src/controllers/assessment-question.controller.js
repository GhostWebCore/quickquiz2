'use strict';

function parseId(value) {
  if (typeof value !== 'string' || !/^\d{1,18}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validateQuestion(body) {
  const errors = [];
  const text = typeof body.question_text === 'string' ? body.question_text.trim() : '';
  const type = body.question_type;
  const points = Number(body.question_points);
  const answer = typeof body.answer_key === 'string' ? body.answer_key.trim() : '';
  let options = null;

  if (!text || text.length > 5000) errors.push('Question text is required and must be 5,000 characters or fewer.');
  if (!['MULTIPLE_CHOICE', 'TRUE_FALSE', 'IDENTIFICATION'].includes(type)) errors.push('Choose a valid question type.');
  if (!Number.isInteger(points) || points < 1 || points > 99999) errors.push('Points must be a whole number between 1 and 99,999.');
  if (!answer || answer.length > 2000) errors.push('An answer key is required and must be 2,000 characters or fewer.');

  if (type === 'MULTIPLE_CHOICE') {
    const sourceOptions = Array.isArray(body.question_options) ? body.question_options : [];
    options = sourceOptions.map((option) => typeof option === 'string' ? option.trim() : '').filter(Boolean);
    if (options.length < 2 || options.length > 10 || options.some((option) => option.length > 500)) errors.push('Multiple choice questions need 2 to 10 options, each 500 characters or fewer.');
    if (new Set(options.map((option) => option.toLocaleLowerCase())).size !== options.length) errors.push('Answer choices must be unique.');
    if (!options.includes(answer)) errors.push('The answer key must match one of the answer choices.');
  } else if (type === 'TRUE_FALSE') {
    if (!['True', 'False'].includes(answer)) errors.push('Choose True or False as the answer key.');
    options = null;
  } else {
    options = null;
  }

  return { errors, values: { question_text: text, question_type: type, question_points: points, question_options: options, answer_key: answer } };
}

async function moveOrder(pool, { assessmentId, userId, itemId, direction, kind }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [assessments] = await connection.execute(
      'SELECT assessment_id FROM tbl_assessments WHERE assessment_id = ? AND assessment_created_by = ? FOR UPDATE',
      [assessmentId, userId]
    );
    if (!assessments.length) {
      await connection.rollback();
      return { found: false };
    }

    let sectionId = null;
    if (kind === 'question') {
      const [questionRows] = await connection.execute(
        `SELECT q.section_id FROM tbl_assessment_questions q JOIN tbl_assessment_sections s ON s.section_id = q.section_id
         WHERE q.question_id = ? AND s.assessment_id = ?`,
        [itemId, assessmentId]
      );
      if (!questionRows.length) {
        await connection.rollback();
        return { found: false };
      }
      sectionId = questionRows[0].section_id;
    }

    const isSection = kind === 'section';
    const selectSql = isSection
      ? 'SELECT section_id AS item_id FROM tbl_assessment_sections WHERE assessment_id = ? ORDER BY section_order, section_id FOR UPDATE'
      : 'SELECT question_id AS item_id FROM tbl_assessment_questions WHERE section_id = ? ORDER BY question_order, question_id FOR UPDATE';
    const [rows] = await connection.execute(selectSql, [isSection ? assessmentId : sectionId]);
    const ids = rows.map((row) => String(row.item_id));
    const index = ids.indexOf(String(itemId));
    if (index < 0) {
      await connection.rollback();
      return { found: false };
    }
    const nextIndex = index + (direction === 'up' ? -1 : 1);
    if (nextIndex < 0 || nextIndex >= ids.length) {
      await connection.commit();
      return { found: true, moved: false };
    }
    [ids[index], ids[nextIndex]] = [ids[nextIndex], ids[index]];
    const updateSql = isSection
      ? 'UPDATE tbl_assessment_sections SET section_order = ? WHERE section_id = ?'
      : 'UPDATE tbl_assessment_questions SET question_order = ? WHERE question_id = ?';
    for (let order = 0; order < ids.length; order += 1) {
      await connection.execute(updateSql, [order + 1, ids[order]]);
    }
    await connection.commit();
    return { found: true, moved: true };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function createAssessmentQuestionController(pool) {
  async function ownedAssessment(assessmentId, userId) {
    const [rows] = await pool.execute(
      'SELECT assessment_id, assessment_name, assessment_type, assessment_status, assessment_shuffle_questions FROM tbl_assessments WHERE assessment_id = ? AND assessment_created_by = ?',
      [assessmentId, userId]
    );
    return rows[0] || null;
  }

  async function ensureDefaultSection(assessmentId) {
    await pool.execute(
      `INSERT IGNORE INTO tbl_assessment_sections (assessment_id, section_title, section_order)
       SELECT ?, 'General Questions', 1 FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM tbl_assessment_sections WHERE assessment_id = ?)`,
      [assessmentId, assessmentId]
    );
  }

  return {
    show: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        if (!assessmentId) return res.status(404).type('text/plain').send('Assessment not found.');
        const assessment = await ownedAssessment(assessmentId, req.session.user.id);
        if (!assessment) return res.status(404).type('text/plain').send('Assessment not found.');
        await ensureDefaultSection(assessmentId);
        res.set('Cache-Control', 'no-store');
        res.render('pages/assessment-questions', {
          title: `${assessment.assessment_name} | Quick Quiz`, assessment,
          user: req.session.user, csrfToken: req.session.csrfToken
        });
      } catch (error) { next(error); }
    },
    list: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        if (!assessmentId) return res.status(400).json({ error: 'Invalid assessment ID.' });
        const assessment = await ownedAssessment(assessmentId, req.session.user.id);
        if (!assessment) return res.status(404).json({ error: 'Assessment not found.' });
        await ensureDefaultSection(assessmentId);
        const [sections] = await pool.execute('SELECT section_id, section_title, section_description, section_order FROM tbl_assessment_sections WHERE assessment_id = ? ORDER BY section_order, section_id', [assessmentId]);
        const [questions] = await pool.execute(
          `SELECT q.question_id, q.section_id, q.question_text, q.question_type, q.question_points, q.question_options, q.answer_key, q.question_order
           FROM tbl_assessment_questions q JOIN tbl_assessment_sections s ON s.section_id = q.section_id
           WHERE s.assessment_id = ? ORDER BY s.section_order, s.section_id, q.question_order, q.question_id`,
          [assessmentId]
        );
        for (const question of questions) {
          if (typeof question.question_options === 'string') question.question_options = JSON.parse(question.question_options);
        }
        res.json({ assessment, sections, questions });
      } catch (error) { next(error); }
    },
    updateShuffle: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const shuffle = req.body?.shuffle_questions;
        if (!assessmentId || typeof shuffle !== 'boolean') return res.status(400).json({ error: 'Provide a valid shuffle setting.' });
        const [result] = await pool.execute(
          'UPDATE tbl_assessments SET assessment_shuffle_questions = ? WHERE assessment_id = ? AND assessment_created_by = ?',
          [shuffle, assessmentId, req.session.user.id]
        );
        if (!result.affectedRows) {
          const [rows] = await pool.execute('SELECT assessment_id FROM tbl_assessments WHERE assessment_id = ? AND assessment_created_by = ?', [assessmentId, req.session.user.id]);
          if (!rows.length) return res.status(404).json({ error: 'Assessment not found.' });
        }
        res.json({ shuffle_questions: shuffle });
      } catch (error) { next(error); }
    },
    createSection: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const title = typeof req.body?.section_title === 'string' ? req.body.section_title.trim() : '';
        const description = typeof req.body?.section_description === 'string' ? req.body.section_description.trim() : '';
        if (!assessmentId) return res.status(400).json({ error: 'Invalid assessment ID.' });
        if (!title || title.length > 120) return res.status(400).json({ error: 'Part name is required and must be 120 characters or fewer.' });
        if (description.length > 2000) return res.status(400).json({ error: 'Part description must be 2,000 characters or fewer.' });
        if (!await ownedAssessment(assessmentId, req.session.user.id)) return res.status(404).json({ error: 'Assessment not found.' });
        const [orderRows] = await pool.execute('SELECT COALESCE(MAX(section_order), 0) + 1 AS next_order FROM tbl_assessment_sections WHERE assessment_id = ?', [assessmentId]);
        const [result] = await pool.execute('INSERT INTO tbl_assessment_sections (assessment_id, section_title, section_description, section_order) VALUES (?, ?, ?, ?)', [assessmentId, title, description || null, orderRows[0].next_order]);
        res.status(201).json({ section: { section_id: result.insertId, section_title: title, section_description: description, section_order: orderRows[0].next_order } });
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A part with that name already exists.' });
        next(error);
      }
    },
    updateSection: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const sectionId = parseId(req.params.sectionId);
        const title = typeof req.body?.section_title === 'string' ? req.body.section_title.trim() : '';
        const description = typeof req.body?.section_description === 'string' ? req.body.section_description.trim() : '';
        if (!assessmentId || !sectionId) return res.status(400).json({ error: 'Invalid assessment or part ID.' });
        if (!title || title.length > 120) return res.status(400).json({ error: 'Part name is required and must be 120 characters or fewer.' });
        if (description.length > 2000) return res.status(400).json({ error: 'Part description must be 2,000 characters or fewer.' });
        if (!await ownedAssessment(assessmentId, req.session.user.id)) return res.status(404).json({ error: 'Assessment not found.' });
        const [existing] = await pool.execute('SELECT section_id FROM tbl_assessment_sections WHERE section_id = ? AND assessment_id = ?', [sectionId, assessmentId]);
        if (!existing.length) return res.status(404).json({ error: 'Part not found.' });
        await pool.execute('UPDATE tbl_assessment_sections SET section_title = ?, section_description = ? WHERE section_id = ? AND assessment_id = ?', [title, description || null, sectionId, assessmentId]);
        res.json({ section: { section_id: sectionId, section_title: title, section_description: description } });
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A part with that name already exists.' });
        next(error);
      }
    },
    deleteSection: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const sectionId = parseId(req.params.sectionId);
        if (!assessmentId || !sectionId) return res.status(400).json({ error: 'Invalid assessment or part ID.' });
        if (!await ownedAssessment(assessmentId, req.session.user.id)) return res.status(404).json({ error: 'Assessment not found.' });
        const [questions] = await pool.execute('SELECT question_id FROM tbl_assessment_questions WHERE section_id = ? LIMIT 1', [sectionId]);
        if (questions.length) return res.status(409).json({ error: 'Move or delete this part’s questions before deleting the part.' });
        const [result] = await pool.execute('DELETE FROM tbl_assessment_sections WHERE section_id = ? AND assessment_id = ?', [sectionId, assessmentId]);
        if (!result.affectedRows) return res.status(404).json({ error: 'Part not found.' });
        res.sendStatus(204);
      } catch (error) { next(error); }
    },
    moveSection: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const sectionId = parseId(req.params.sectionId);
        const direction = req.body?.direction;
        if (!assessmentId || !sectionId || !['up', 'down'].includes(direction)) return res.status(400).json({ error: 'Choose a valid part and move direction.' });
        const result = await moveOrder(pool, { assessmentId, userId: req.session.user.id, itemId: sectionId, direction, kind: 'section' });
        if (!result.found) return res.status(404).json({ error: 'Part not found.' });
        res.json({ moved: result.moved });
      } catch (error) { next(error); }
    },
    createQuestion: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const sectionId = parseId(String(req.body?.section_id ?? ''));
        if (!assessmentId || !sectionId) return res.status(400).json({ error: 'Choose a valid part.' });
        if (!await ownedAssessment(assessmentId, req.session.user.id)) return res.status(404).json({ error: 'Assessment not found.' });
        const [sections] = await pool.execute('SELECT section_id FROM tbl_assessment_sections WHERE section_id = ? AND assessment_id = ?', [sectionId, assessmentId]);
        if (!sections.length) return res.status(400).json({ error: 'Choose a part in this assessment.' });
        const { errors, values } = validateQuestion(req.body || {});
        if (errors.length) return res.status(400).json({ error: errors[0], details: errors });
        const [orderRows] = await pool.execute('SELECT COALESCE(MAX(question_order), 0) + 1 AS next_order FROM tbl_assessment_questions WHERE section_id = ?', [sectionId]);
        const [result] = await pool.execute(
          'INSERT INTO tbl_assessment_questions (section_id, question_text, question_type, question_points, question_options, answer_key, question_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [sectionId, values.question_text, values.question_type, values.question_points, values.question_options ? JSON.stringify(values.question_options) : null, values.answer_key, orderRows[0].next_order]
        );
        res.status(201).json({ question_id: result.insertId });
      } catch (error) { next(error); }
    },
    updateQuestion: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const questionId = parseId(req.params.questionId);
        const sectionId = parseId(String(req.body?.section_id ?? ''));
        if (!assessmentId || !questionId || !sectionId) return res.status(400).json({ error: 'Invalid assessment, part, or question ID.' });
        if (!await ownedAssessment(assessmentId, req.session.user.id)) return res.status(404).json({ error: 'Assessment not found.' });
        const { errors, values } = validateQuestion(req.body || {});
        if (errors.length) return res.status(400).json({ error: errors[0], details: errors });
        const [validTargets] = await pool.execute(
          `SELECT target.section_id FROM tbl_assessment_sections target WHERE target.section_id = ? AND target.assessment_id = ?`,
          [sectionId, assessmentId]
        );
        const [ownedQuestions] = await pool.execute(
          `SELECT q.question_id FROM tbl_assessment_questions q JOIN tbl_assessment_sections s ON s.section_id = q.section_id
           WHERE q.question_id = ? AND s.assessment_id = ?`,
          [questionId, assessmentId]
        );
        if (!ownedQuestions.length) return res.status(404).json({ error: 'Question not found.' });
        if (!validTargets.length) return res.status(400).json({ error: 'Choose a part in this assessment.' });
        await pool.execute(
          `UPDATE tbl_assessment_questions q JOIN tbl_assessment_sections s ON s.section_id = q.section_id
           JOIN tbl_assessment_sections target ON target.section_id = ? AND target.assessment_id = s.assessment_id
           SET q.section_id = ?, q.question_text = ?, q.question_type = ?, q.question_points = ?, q.question_options = ?, q.answer_key = ?
           WHERE q.question_id = ? AND s.assessment_id = ?`,
          [sectionId, sectionId, values.question_text, values.question_type, values.question_points, values.question_options ? JSON.stringify(values.question_options) : null, values.answer_key, questionId, assessmentId]
        );
        res.json({ message: 'Question updated.' });
      } catch (error) { next(error); }
    },
    deleteQuestion: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const questionId = parseId(req.params.questionId);
        if (!assessmentId || !questionId) return res.status(400).json({ error: 'Invalid assessment or question ID.' });
        if (!await ownedAssessment(assessmentId, req.session.user.id)) return res.status(404).json({ error: 'Assessment not found.' });
        const [result] = await pool.execute(
          'DELETE q FROM tbl_assessment_questions q JOIN tbl_assessment_sections s ON s.section_id = q.section_id WHERE q.question_id = ? AND s.assessment_id = ?',
          [questionId, assessmentId]
        );
        if (!result.affectedRows) return res.status(404).json({ error: 'Question not found.' });
        res.sendStatus(204);
      } catch (error) { next(error); }
    },
    moveQuestion: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const questionId = parseId(req.params.questionId);
        const direction = req.body?.direction;
        if (!assessmentId || !questionId || !['up', 'down'].includes(direction)) return res.status(400).json({ error: 'Choose a valid question and move direction.' });
        const result = await moveOrder(pool, { assessmentId, userId: req.session.user.id, itemId: questionId, direction, kind: 'question' });
        if (!result.found) return res.status(404).json({ error: 'Question not found.' });
        res.json({ moved: result.moved });
      } catch (error) { next(error); }
    }
  };
}

module.exports = { createAssessmentQuestionController };
