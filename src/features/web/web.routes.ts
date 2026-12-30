import { Router } from 'express';
import { googleCallback, googleStart } from '../auth/google.controller';
import { optionalAuth, requireWebAuth, requireWebAdmin } from '../auth/auth.middleware';
import { emailLimiter, loginLimiters } from '../auth/auth.limits';
import {
  forgotPasswordAction,
  forgotPasswordPage,
  resendResetAction,
  resendSignUpAction,
  resetPasswordAction,
  resetPasswordPage,
  verifyEmailAction,
  verifyEmailPage,
} from '../auth/email-code.controller';
import adminRoutes from '../admin/admin.routes';
import {
  home,
  loginPage,
  registerPage,
  loginAction,
  registerAction,
  logoutAction,
  dashboard,
  verificationsPage,
  verificationDetailPage,
  verificationDetailModal,
  deleteVerificationAction,
  usagePage,
  creditsRedirect,
  purchaseCreditsAction,
  radarPage,
  radarAction,
  profileAction,
  passwordAction,
  accountPage,
  accountAction,
  subscriptionPage,
  paymentsListRedirect,
  changePlanAction,
  verifyPage,
  verifyAction,
  apiKeysPage,
  createApiKeyAction,
  generateApiKeyAction,
  lockApiKeyAction,
  enableApiKeyAction,
  disableApiKeyAction,
  deleteApiKeyAction,
  docsPage,
  pricingPage,
  checkoutPlanPage,
  checkoutPackPage,
  paymentDetailPage,
  submitPaymentAction,
  cancelPaymentAction,
} from './web.controller';

const router = Router();

router.use(optionalAuth);

router.get('/', home);
router.get('/login', loginPage);
router.get('/register', registerPage);
router.post('/login', loginLimiters, loginAction);
router.post('/register', emailLimiter, registerAction);
router.get('/register/verify', verifyEmailPage);
router.post('/register/verify', verifyEmailAction);
router.post('/register/resend', emailLimiter, resendSignUpAction);
router.get('/forgot-password', forgotPasswordPage);
router.post('/forgot-password', emailLimiter, forgotPasswordAction);
router.get('/reset-password', resetPasswordPage);
router.post('/reset-password', resetPasswordAction);
router.post('/reset-password/resend', emailLimiter, resendResetAction);
router.get('/logout', logoutAction);
router.get('/auth/google', googleStart);
router.get('/auth/google/callback', googleCallback);
router.get('/docs', docsPage);
router.get('/docs/api', docsPage);
router.get('/pricing', pricingPage);

router.use('/admin', requireWebAdmin, adminRoutes);

router.get('/dashboard', requireWebAuth, dashboard);
router.get('/verifications', requireWebAuth, verificationsPage);
router.get('/verifications/:id/modal', requireWebAuth, verificationDetailModal);
router.get('/verifications/:id', requireWebAuth, verificationDetailPage);
router.post('/verifications/:id/delete', requireWebAuth, deleteVerificationAction);
/** Avoid `/usage` — blocked on some Apache hosts (AH01630 → /var/www/usage). */
router.get('/app/usage', requireWebAuth, usagePage);
router.get('/credits', requireWebAuth, creditsRedirect);
router.post('/credits/purchase', requireWebAuth, purchaseCreditsAction);
router.get('/subscription', requireWebAuth, subscriptionPage);
router.post('/subscription/plan', requireWebAuth, changePlanAction);
router.get('/checkout/plan/:code', requireWebAuth, checkoutPlanPage);
router.get('/checkout/pack/:id', requireWebAuth, checkoutPackPage);
router.get('/payments', requireWebAuth, paymentsListRedirect);
router.get('/payments/:id', requireWebAuth, paymentDetailPage);
router.post('/payments/:id/submit', requireWebAuth, submitPaymentAction);
router.post('/payments/:id/cancel', requireWebAuth, cancelPaymentAction);
router.get('/radar', requireWebAuth, radarPage);
router.post('/radar', requireWebAuth, radarAction);
router.post('/profile', requireWebAuth, profileAction);
router.post('/profile/password', requireWebAuth, passwordAction);
router.get('/account', requireWebAuth, accountPage);
router.post('/account', requireWebAuth, accountAction);
router.post('/account/plan', requireWebAuth, changePlanAction);
router.get('/verify', requireWebAuth, verifyPage);
router.post('/app/verify', requireWebAuth, verifyAction);
router.get('/api-keys', requireWebAuth, apiKeysPage);
router.post('/api-keys/generate', requireWebAuth, generateApiKeyAction);
router.post('/api-keys', requireWebAuth, createApiKeyAction);
router.post('/api-keys/:id/lock', requireWebAuth, lockApiKeyAction);
router.post('/api-keys/:id/enable', requireWebAuth, enableApiKeyAction);
router.post('/api-keys/:id/disable', requireWebAuth, disableApiKeyAction);
router.post('/api-keys/:id/delete', requireWebAuth, deleteApiKeyAction);

/** Pages. Public site, subscriber dashboard, and the admin area. */
export default router;
