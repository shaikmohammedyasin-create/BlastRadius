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
