'use strict';
function createHomeController() {
  return (_req, res) => res.render('pages/index', { title: 'Quick Quiz | Online Assessments' });
}
module.exports = { createHomeController };
