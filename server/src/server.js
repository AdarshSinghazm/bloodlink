import { config } from './config.js';
import { connectDb } from './db.js';
import { createApp } from './app.js';
import { startScheduler } from './services/matching.js';
import { seedDemo } from './seed.js';

await connectDb(config.mongoUri);
if (config.seedDemo) await seedDemo();

const app = createApp();
const server = app.listen(config.port, () => console.log(`[api] listening on :${config.port}`));
const stopScheduler = startScheduler();

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    stopScheduler();
    server.close(() => process.exit(0));
  });
}
