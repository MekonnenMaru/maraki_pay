import { Router } from 'express';
import { requireBingoApiKey } from './bingo-compat.middleware';
import {
  health,
  verifyUniversal,
  verifyCbe,
  verifyTelebirr,
  verifyDashen,
  verifyAbyssinia,
  verifyCbeBirr,
  verifyMpesa,
} from './bingo-compat.controller';

const router = Router();

router.get('/health', health);

router.post('/verify', requireBingoApiKey, verifyUniversal);
router.post('/verify-cbe', requireBingoApiKey, verifyCbe);
router.post('/verify-telebirr', requireBingoApiKey, verifyTelebirr);
router.post('/verify-dashen', requireBingoApiKey, verifyDashen);
router.post('/verify-abyssinia', requireBingoApiKey, verifyAbyssinia);
router.post('/verify-cbebirr', requireBingoApiKey, verifyCbeBirr);
router.post('/verify-mpesa', requireBingoApiKey, verifyMpesa);

export default router;
