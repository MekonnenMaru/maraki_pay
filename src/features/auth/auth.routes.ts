import { Router } from 'express';
import { register, verifySignUp, login, logout, me } from './auth.controller';
import { validate } from '../../shared/middleware/validate.middleware';
import { registerSchema, loginSchema, verifySignUpSchema } from './auth.schema';
import { requireAuth } from './auth.middleware';
import { emailLimiter, loginLimiters } from './auth.limits';

const router = Router();

router.post('/register', emailLimiter, validate(registerSchema), register);
router.post('/register/verify', validate(verifySignUpSchema), verifySignUp);
router.post('/login', loginLimiters, validate(loginSchema), login);
router.post('/logout', logout);
router.get('/me', requireAuth, me);

/** Auth API. Register, login, logout, and the current user under `/api/v1/auth`. */
export default router;
