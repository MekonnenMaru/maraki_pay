import { Router } from 'express';
import authRoutes from '../features/auth/auth.routes';
import verificationRoutes from '../features/verification/verification.routes';
import apiKeyRoutes from '../features/api-keys/apiKey.routes';

const router = Router();

router.use('/auth', authRoutes);
router.use('/', verificationRoutes);
router.use('/api-keys', apiKeyRoutes);

/** v1 API. Mounts auth, verification, and API keys under `/api/v1` and `/api`. */
export default router;
