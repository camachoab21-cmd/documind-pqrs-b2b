import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import {
  cancel,
  cleanupSession,
  createRoutine,
  deletePreferences,
  deleteRoutine,
  getAudit,
  getEmergency,
  getHistory,
  getPreferencesHandler,
  getStatus,
  getTools,
  listRoutinesHandler,
  putPreferences,
  resume,
  routineRuns,
  run,
  runRoutine,
  stop,
  tool,
  updateRoutine,
} from '../jarvis/controller.js';

const router = Router();
router.use(authMiddleware);

router.get('/status', getStatus);
router.get('/tools', getTools);
router.post('/run', run);
router.post('/tool/:tool', tool);
router.post('/session/cleanup', cleanupSession);
router.get('/history', getHistory);
router.get('/audit', getAudit);
router.get('/preferences', getPreferencesHandler);
router.put('/preferences', putPreferences);
router.delete('/preferences', deletePreferences);
router.post('/cancel', cancel);
router.post('/stop', stop);
router.post('/resume', resume);
router.get('/emergency', getEmergency);

router.get('/routines', listRoutinesHandler);
router.post('/routines', createRoutine);
router.put('/routines/:id', updateRoutine);
router.delete('/routines/:id', deleteRoutine);
router.post('/routines/:id/run', runRoutine);
router.get('/routines/:id/history', routineRuns);

export default router;
