import type { IncomingMessage, ServerResponse } from 'node:http';
import { connectDB } from '../server/db.ts';
import { createApp } from '../server/app.ts';

// Express API mounted as a single Vercel serverless function (catch-all under /api).
const app = createApp({
  mountNotFound: false,
  isCombinedServer: true,
});

const handler = app as unknown as (req: IncomingMessage, res: ServerResponse) => void;

let dbReady: Promise<unknown> | null = null;

// Cold Vercel instances must ride out the Atlas M0 cluster wake-up. Two attempts
// stay within Vercel's default 10s function budget: 3.8s + 1.2s delay + 3.8s ≈ 8.8s.
const CONNECT_ATTEMPTS = 2;
const CONNECT_RETRY_DELAY_MS = 1200;
const CONNECT_TIMEOUT_MS = 3800;

async function connectWithRetry(): Promise<unknown> {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    throw new Error('MONGODB_URI is not set.');
  }
  for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt++) {
    try {
      return await connectDB(uri, { exitOnError: false, serverSelectionTimeoutMS: CONNECT_TIMEOUT_MS });
    } catch (err) {
      if (attempt === CONNECT_ATTEMPTS) throw err;
      await new Promise((resolve) => setTimeout(resolve, CONNECT_RETRY_DELAY_MS));
    }
  }
  throw new Error('Unreachable');
}

function ensureConnected(): Promise<unknown> {
  if (!dbReady) {
    dbReady = connectWithRetry().catch((err) => {
      dbReady = null;
      throw err;
    });
  }
  return dbReady;
}

export default async function api(req: IncomingMessage, res: ServerResponse): Promise<void> {
  // Vercel injects matched catch-all params (e.g. "...path") into the request
  // query. Strip them so Express's strict validation sees only real client params.
  if (req.url) {
    const url = new URL(req.url, 'http://localhost');
    let changed = false;
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith('...')) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (changed) {
      req.url = `${url.pathname}${url.search}`;
    }
  }
  const query = (req as unknown as { query?: Record<string, unknown> }).query;
  if (query && typeof query === 'object') {
    for (const key of Object.keys(query)) {
      if (key.startsWith('...')) delete query[key];
    }
  }
  try {
    await ensureConnected();
  } catch {
    // Let the Express layer answer with its 503 DATABASE_DISCONNECTED contract.
  }
  handler(req, res);
}
