import 'dotenv/config';
import './config/env';
import app from './app';
import { env } from './config/env';
import { initDatabase } from './config/init-database';
import { connectDatabase } from './config/database';
import { ensureCatalogDefaults } from './features/catalog/catalog.service';
import { backfillLegacySubscriptions } from './features/subscription/subscription.service';
import { ensureSiteDefaults } from './features/cms/cms.service';
import { ensurePlatformSettings } from './features/platform/platform.service';
import { ensurePaymentMethodDefaults } from './features/payments/payment.service';
import { isMailEnabled } from './shared/mail/mailer';
import { logger } from './shared/utils/logger';
import { isMysqlReadOnlyError } from './shared/utils/mysql-errors';

async function runStartupBootstrap(): Promise<void> {
  const steps: { name: string; run: () => Promise<unknown> }[] = [
    { name: 'catalog defaults', run: () => ensureCatalogDefaults() },
    { name: 'subscription backfill', run: () => backfillLegacySubscriptions() },
    { name: 'site defaults', run: () => ensureSiteDefaults() },
    { name: 'platform settings', run: () => ensurePlatformSettings() },
    { name: 'payment methods', run: () => ensurePaymentMethodDefaults() },
  ];

  for (const step of steps) {
    try {
      await step.run();
    } catch (err) {
      if (isMysqlReadOnlyError(err)) {
        logger.warn(
          { step: step.name },
          'Startup bootstrap skipped a write — MySQL is read-only (app will still start)',
        );
        continue;
      }
      throw err;
    }
  }
}

async function main() {
  await initDatabase();
  await connectDatabase();
  await runStartupBootstrap();

  if (env.NODE_ENV === 'production' && !isMailEnabled()) {
    logger.warn('SMTP is not set up: sign-ups are not checking emails, and Forgot password is off');
  }

  app.listen(env.PORT, () => {
    logger.info(`Server running at http://localhost:${env.PORT}`);
  });
}

main().catch((err) => {
  logger.error(err);
  process.exit(1);
});
