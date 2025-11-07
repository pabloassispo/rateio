import http from 'http';
import app from './app.js';
import { assertEnv } from './config/env.js';
import { withPrismaShutdown } from './config/prisma.js';
import { startProgressChecker } from './workers/progress-checker.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST || '0.0.0.0';

async function bootstrap() {
  try {
    assertEnv();
    await withPrismaShutdown();
    startProgressChecker();

    const server = http.createServer(app);
    
    server.listen(port, host, () => {
      console.log(`🚀 Server running on http://${host}:${port}`);
      console.log(`📊 Health check available at http://${host}:${port}/health`);
    });

    server.on('error', (error) => {
      console.error('❌ Server error:', error);
      process.exit(1);
    });

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

bootstrap();