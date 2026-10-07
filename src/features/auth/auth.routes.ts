import { Router } from 'express';
import { register, login, logout, me } from './auth.controller';
import { validate } from '../../shared/middleware/validate.middleware';
import { registerSchema, loginSchema } from './auth.schema';
import { requireAuth } from './auth.middleware';

const router = Router();

router.post('/register', validate(registerSchema), register);
router.post('/login', validate(loginSchema), login);
router.post('/logout', logout);
router.get('/me', requireAuth, me);

/** Auth API. Register, login, logout, and the current user under `/api/v1/auth`. */
export default router;
