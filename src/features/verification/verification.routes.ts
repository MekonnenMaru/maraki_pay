import { Router } from 'express';
import {
  verify,
  verifyBatch,
  history,
  getByRequestId,
  providers,
} from './verification.controller';
import { validate } from '../../shared/middleware/validate.middleware';
import { verifySchema, batchVerifySchema } from './verification.schema';
import { requireAuth } from '../auth/auth.middleware';

const router = Router();

router.use(requireAuth);

router.get('/providers', providers);
router.post('/verify', validate(verifySchema), verify);
router.post('/verify/batch', validate(batchVerifySchema), verifyBatch);
router.get('/verify/history', history);
router.get('/verify/:requestId', getByRequestId);

/** v1 verification. `POST /api/v1/verify` and the history routes. Result sits under `data`. */
export default router;
