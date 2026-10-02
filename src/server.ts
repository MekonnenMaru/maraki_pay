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
import { logger } from './shared/utils/logger';

async function main() {
  await initDatabase();
  await connectDatabase();
  await ensureCatalogDefaults();
  await backfillLegacySubscriptions();
  await ensureSiteDefaults();
  await ensurePlatformSettings();
  await ensurePaymentMethodDefaults();

  app.listen(env.PORT, () => {
    logger.info(`Server running at http://localhost:${env.PORT}`);
  });
}

main().catch((err) => {
  logger.error(err);
  process.exit(1);
});
