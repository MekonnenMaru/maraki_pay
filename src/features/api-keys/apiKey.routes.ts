import { Router } from 'express';
import {
  create,
  list,
  lock,
  enable,
  disable,
  remove,
  createKeyValidator,
} from './apiKey.controller';
import { requireAuth } from '../auth/auth.middleware';

const router = Router();

router.use(requireAuth);

router.get('/', list);
router.post('/', createKeyValidator, create);
router.post('/:id/lock', lock);
router.post('/:id/enable', enable);
router.post('/:id/disable', disable);
router.delete('/:id', remove);

/** API keys. Create, list, lock, and delete keys under `/api/v1/api-keys`. */
export default router;
