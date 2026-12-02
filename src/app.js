'use strict';
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const pinoHttp = require('pino-http');
const { createHomeController } = require('./controllers/home.controller');
const { createLoginController, createUserControllers } = require('./controllers/login.controller');
const { createAdminController } = require('./controllers/admin.controller');
const { createFacultyController } = require('./controllers/faculty.controller');
const { createAssessmentController } = require('./controllers/assessment.controller');
const { createAssessmentQuestionController } = require('./controllers/assessment-question.controller');
const { createAssessmentResultController } = require('./controllers/assessment-result.controller');
const { createStudentResponseController } = require('./controllers/student-response.controller');
const { createStudentAssessmentController } = require('./controllers/student-assessment.controller');
const { createStudentAttemptController } = require('./controllers/student-attempt.controller');
const { createIndexRouter } = require('./routes/index.routes');
const { publicLimiter, loginLimiter } = require('./middleware/rate-limit.middleware');
const { requestId } = require('./middleware/security.middleware');
const { notFound } = require('./middleware/not-found.middleware');
const { errorHandler } = require('./middleware/error.middleware');

function createApp({ config, logger, pool, sessionMiddleware }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => req.id, redact: ['req.headers.authorization', 'req.headers.cookie'] }));
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], baseUri: ["'self'"], frameAncestors: ["'none'"], formAction: ["'self'"],
      scriptSrc: ["'self'"], styleSrc: ["'self'", 'https://fonts.googleapis.com'], imgSrc: ["'self'", 'data:'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'], objectSrc: ["'none'"],
      upgradeInsecureRequests: config.NODE_ENV === 'production' ? [] : null
    } },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: config.NODE_ENV === 'production' ? { maxAge: 15552000, includeSubDomains: true, preload: false } : false
  }));
  app.use(express.urlencoded({ extended: false, limit: '10kb' }));
  app.use(express.json({ limit: '2mb' }));
  app.use(sessionMiddleware);
  app.use('/assets', express.static(path.join(__dirname, '..', 'public'), { fallthrough: false, maxAge: config.NODE_ENV === 'production' ? '1d' : 0 }));
  app.use(publicLimiter);
  app.use('/', createIndexRouter({
    homeController: createHomeController(),
    adminController: createAdminController(pool),
    facultyController: createFacultyController(pool),
    loginController: createLoginController(pool),
    userControllers: createUserControllers(pool),
    assessmentController: createAssessmentController(pool),
    assessmentQuestionController: createAssessmentQuestionController(pool),
    assessmentResultController: createAssessmentResultController(pool),
    studentResponseController: createStudentResponseController(pool),
    studentAssessmentController: createStudentAssessmentController(pool),
    studentAttemptController: createStudentAttemptController(pool),
    loginLimiter
  }));
  app.get('/health/live', (_req, res) => res.status(200).json({ status: 'ok' }));
  app.use(notFound);
  app.use(errorHandler(logger, config.NODE_ENV === 'production'));
  return app;
}
module.exports = { createApp };
