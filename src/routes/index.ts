import { Router } from 'express';
import authRoutes from '../features/auth/auth.routes';
import verificationRoutes from '../features/verification/verification.routes';
import apiKeyRoutes from '../features/api-keys/apiKey.routes';

const router = Router();

router.use('/auth', authRoutes);
router.use('/', verificationRoutes);
router.use('/api-keys', apiKeyRoutes);

export default router;
