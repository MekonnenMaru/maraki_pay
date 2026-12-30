import { Router } from 'express';
import {
  overview,
  usersPage,
  userDetailPage,
  userEditPage,
  updateUserAction,
  resetUserPasswordAction,
  toggleUserAction,
  deleteUserAction,
  updatePlanAction,
  addCreditsAction,
  removeCreditsAction,
  providersPage,
  createProviderAction,
  updateProviderAction,
  toggleProviderAction,
  verificationsPage,
  verificationDetailPage,
  verificationDetailModal,
  deleteVerificationAction,
  usagePage,
  creditsPage,
  platformCreditAction,
  apiKeysPage,
  adminCreateApiKeyAction,
  adminVerifyPage,
  adminVerifyAction,
  revealApiKeySecretAction,
  lockKeyAction,
  enableKeyAction,
  disableKeyAction,
  auditPage,
  webhooksPage,
  webhookDetailPage,
  settingsPage,
  createPlanAction,
  updatePlanCatalogAction,
  deletePlanAction,
  createPlanTermAction,
  updatePlanTermAction,
  deletePlanTermAction,
  createPackAction,
  updatePackAction,
  deletePackAction,
  updateRegistrationSettingsAction,
  globalPage,
  updateGlobalPageAction,
  uploadGlobalMediaAction,
  deleteGlobalMediaAction,
  setHeroImageAction,
  paymentMethodsRedirect,
  createPaymentMethodAction,
  updatePaymentMethodAction,
  deletePaymentMethodAction,
  paymentsPage,
  paymentDetailAdminPage,
  confirmPaymentAction,
  rejectPaymentAction,
} from './admin.controller';
import { uploadSiteImage } from '../cms/cms.upload';

const router = Router();

router.get('/', overview);
router.get('/users', usersPage);
router.get('/users/:id', userDetailPage);
router.get('/users/:id/edit', userEditPage);
router.post('/users/:id', updateUserAction);
router.post('/users/:id/password', resetUserPasswordAction);
router.post('/users/:id/toggle', toggleUserAction);
router.post('/users/:id/delete', deleteUserAction);
router.post('/users/:id/plan', updatePlanAction);
router.post('/users/:id/credits/add', addCreditsAction);
router.post('/users/:id/credits/remove', removeCreditsAction);

router.get('/providers', providersPage);
router.post('/providers', createProviderAction);
router.post('/providers/:id', updateProviderAction);
router.post('/providers/:id/toggle', toggleProviderAction);

router.get('/verifications', verificationsPage);
router.get('/verifications/:id/modal', verificationDetailModal);
router.get('/verifications/:id', verificationDetailPage);
router.post('/verifications/:id/delete', deleteVerificationAction);

router.get('/usage', usagePage);
router.get('/credits', creditsPage);
router.post('/credits', platformCreditAction);

router.get('/verify', adminVerifyPage);
router.post('/verify', adminVerifyAction);

router.get('/api-keys', apiKeysPage);
router.post('/api-keys', adminCreateApiKeyAction);
router.get('/api-keys/:id/secret', revealApiKeySecretAction);
router.post('/api-keys/:id/lock', lockKeyAction);
router.post('/api-keys/:id/enable', enableKeyAction);
router.post('/api-keys/:id/disable', disableKeyAction);

router.get('/audit', auditPage);
router.get('/webhooks', webhooksPage);
router.get('/webhooks/:id', webhookDetailPage);
router.get('/settings', settingsPage);
router.post('/settings/plans', createPlanAction);
router.post('/settings/plans/:id', updatePlanCatalogAction);
router.post('/settings/plans/:id/delete', deletePlanAction);
router.post('/settings/plans/:planId/terms', createPlanTermAction);
router.post('/settings/plan-terms/:id', updatePlanTermAction);
router.post('/settings/plan-terms/:id/delete', deletePlanTermAction);
router.post('/settings/packs', createPackAction);
router.post('/settings/packs/:id', updatePackAction);
router.post('/settings/packs/:id/delete', deletePackAction);
router.post('/settings/registration', updateRegistrationSettingsAction);

router.get('/global-page', globalPage);
router.post('/global-page', updateGlobalPageAction);
router.post('/global-page/media', uploadSiteImage.single('image'), uploadGlobalMediaAction);
router.post('/global-page/media/:id/delete', deleteGlobalMediaAction);
router.post('/global-page/hero-image', setHeroImageAction);

router.get('/payment-methods', paymentMethodsRedirect);
router.post('/payment-methods', createPaymentMethodAction);
router.post('/payment-methods/:id', updatePaymentMethodAction);
router.post('/payment-methods/:id/delete', deletePaymentMethodAction);

router.get('/payments', paymentsPage);
router.get('/payments/:id', paymentDetailAdminPage);
router.post('/payments/:id/confirm', confirmPaymentAction);
router.post('/payments/:id/reject', rejectPaymentAction);

/** Admin pages. Subscribers, banks, checks, plans, and payments. */
export default router;
