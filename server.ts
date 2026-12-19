import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { connectDB, disconnectDB } from './server/db.ts';
import { createApp } from './server/app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const port = Number(process.env.PORT || 3000);
  const mongoUri = (process.env.MONGODB_URI || '').trim();
  if (!mongoUri) {
    throw new Error(
      'MONGODB_URI is required. Set it to a reachable MongoDB connection string before starting the server.'
    );
  }
  await connectDB(mongoUri, { exitOnError: false });
  console.log('[BlastRadius] Connected to MongoDB.');

  const app = createApp({
    clientOrigin: process.env.APP_URL || process.env.CLIENT_ORIGIN || `http://localhost:${port}`,
    mountNotFound: false,
    isCombinedServer: true,
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        return res.sendFile(indexFile);
      }
      return res.status(404).send('Build output not found. Run npm run build first.');
    });
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`[BlastRadius] Full-stack server running on http://localhost:${port}`);
  });

  const shutdown = async () => {
    server.close();
    await disconnectDB().catch((err) => {
      console.error('[BlastRadius] Warning: failed to disconnect from MongoDB during shutdown:', err);
    });
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('[BlastRadius] FATAL: failed to start server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
