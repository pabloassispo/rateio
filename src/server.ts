import http from 'http';

import app from './app.js';
import { assertEnv } from './config/env.js';
import { withPrismaShutdown } from './config/prisma.js';
import { startProgressChecker } from './workers/progress-checker.js';

const port = Number(process.env.PORT ?? 3333);

async function bootstrap() {
  assertEnv();
  await withPrismaShutdown();
  startProgressChecker();

  const server = http.createServer(app);
  server.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`Server listening on port ${port}`);
  });
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('Failed to start server', error);
  process.exit(1);
});
