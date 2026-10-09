import { Router } from 'express';
import { requireDirectApiKey } from './direct.middleware';
import {
  health,
  verifyUniversal,
  verifyCbe,
  verifyTelebirr,
  verifyDashen,
  verifyAbyssinia,
  verifyCbeBirr,
  verifyMpesa,
} from './direct.controller';

const router = Router();

router.get('/health', health);

router.post('/verify', requireDirectApiKey, verifyUniversal);
router.post('/verify-cbe', requireDirectApiKey, verifyCbe);
router.post('/verify-telebirr', requireDirectApiKey, verifyTelebirr);
router.post('/verify-dashen', requireDirectApiKey, verifyDashen);
router.post('/verify-abyssinia', requireDirectApiKey, verifyAbyssinia);
router.post('/verify-cbebirr', requireDirectApiKey, verifyCbeBirr);
router.post('/verify-mpesa', requireDirectApiKey, verifyMpesa);


console.log('wwwwwwwwwwwwwwwwwwwwwwwwwwwwwrouter', router);

/** Direct routes. Flat JSON verify calls. The bank is the path: `/verify-cbe`, `/verify-telebirr`, and the rest. */
export default router;
