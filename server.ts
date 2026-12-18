import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { connectDB } from './server/db.ts';
import { createApp } from './server/app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const port = Number(process.env.PORT || 3000);
  const mongoUri = (process.env.MONGODB_URI || '').trim();

  if (mongoUri) {
    await connectDB(mongoUri, { exitOnError: true });
    console.log('[BlastRadius] Connected to MongoDB.');
  } else if (process.env.DISABLE_HMR === 'true' && process.env.NODE_ENV !== 'production') {
    console.warn(
      '[BlastRadius] MONGODB_URI is not set. API persistence endpoints will return 503 until configured.'
    );
  } else {
    console.error('[BlastRadius] FATAL: MONGODB_URI is not set. Exiting immediately.');
    process.exit(1);
  }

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

  app.listen(port, '0.0.0.0', () => {
    console.log(`[BlastRadius] Full-stack server running on http://localhost:${port}`);
  });
}

startServer();
