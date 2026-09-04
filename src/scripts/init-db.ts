import 'dotenv/config';
import '../config/env';
import { initDatabase } from '../config/init-database';

initDatabase({ seed: true })
  .then(() => {
    console.log('Database initialization complete');
    process.exit(0);
  })
  .catch((error: unknown) => {
    console.error('Database initialization failed:', error);
    process.exit(1);
  });
