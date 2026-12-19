import dotenv from 'dotenv';
import mongoose, { type Connection } from 'mongoose';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

export interface EnvConfig {
  mongodbUri: string;
  port: number;
  clientOrigin: string;
  nodeEnv: string;
}

export function loadEnv({ exitOnMissingMongo = true } = {}): EnvConfig {
  const mongodbUri = (process.env.MONGODB_URI || '').trim();
  const parsedPort = Number(process.env.PORT || 4000);
  const clientOrigin = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').trim();
  const nodeEnv = (process.env.NODE_ENV || 'development').trim();

  if (exitOnMissingMongo && !mongodbUri) {
    console.error('[BlastRadius] FATAL: MONGODB_URI is not set. Exiting immediately.');
    process.exit(1);
  }

  return {
    mongodbUri,
    port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 4000,
    clientOrigin,
    nodeEnv,
  };
}

export interface ConnectOptions {
  exitOnError?: boolean;
  /** Mongoose serverSelectionTimeoutMS. Default 5000ms. */
  serverSelectionTimeoutMS?: number;
}

export async function connectDB(uri: string, options: ConnectOptions = {}): Promise<Connection> {
  const { exitOnError = true, serverSelectionTimeoutMS = 5000 } = options;
  if (!uri || !uri.trim()) {
    const message = '[BlastRadius] FATAL: MONGODB_URI is missing. Refusing to start without MongoDB.';
    console.error(message);
    if (exitOnError) process.exit(1);
    throw new Error(message);
  }

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS });
    return mongoose.connection;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[BlastRadius] FATAL: Failed to connect to MongoDB:', message);
    if (exitOnError) process.exit(1);
    throw err;
  }
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}

// Cold Vercel instances must ride out the Atlas M0 cluster wake-up. Two
// attempts stay within Vercel's default 10s function budget:
// 3.8s + 1.2s delay + 3.8s ≈ 8.8s.
const CONNECT_ATTEMPTS = 2;
const CONNECT_RETRY_DELAY_MS = 1200;
const CONNECT_TIMEOUT_MS = 3800;

async function connectWithRetry(uri: string): Promise<Connection> {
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

/**
 * Returns a single Mongoose connection, caching one connect attempt per
 * serverless instance. Fast path: if the global mongoose connection is already
 * ready (e.g. in tests, where MongoMemoryServer connects mongoose directly) we
 * resolve immediately. Otherwise one shared connect-with-retry promise is held
 * on globalThis so concurrent requests ride the same attempt; on failure the
 * cached promise is cleared so a later request may retry.
 */
export function ensureDBConnected(): Promise<Connection> {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve(mongoose.connection);
  }
  const scope = globalThis as typeof globalThis & {
    __mongooseConn?: Connection;
    __mongoosePromise?: Promise<Connection> | null;
  };
  if (scope.__mongooseConn) {
    return Promise.resolve(scope.__mongooseConn);
  }
  if (!scope.__mongoosePromise) {
    const uri = (process.env.MONGODB_URI || '').trim();
    if (!uri) {
      throw new Error('MONGODB_URI is not set.');
    }
    scope.__mongoosePromise = connectWithRetry(uri)
      .then((conn) => {
        scope.__mongooseConn = conn;
        scope.__mongoosePromise = null;
        return conn;
      })
      .catch((err) => {
        scope.__mongoosePromise = null;
        throw err;
      });
  }
  return scope.__mongoosePromise;
}

/**
 * Disconnects the active Mongoose connection (if any) and clears the
 * globalThis connection cache so a later call to `ensureDBConnected()`
 * cannot fast-path onto a stale connection.
 */
export async function disconnectDB(): Promise<void> {
  const scope = globalThis as typeof globalThis & {
    __mongooseConn?: Connection;
    __mongoosePromise?: Promise<Connection> | null;
  };
  if (mongoose.connection.readyState === 1) {
    await mongoose.disconnect();
  }
  scope.__mongooseConn = undefined;
  scope.__mongoosePromise = null;
}
