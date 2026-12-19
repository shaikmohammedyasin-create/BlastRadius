import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import type { DependencyCriticality, DependencyType, ServiceTier } from '../shared/types.ts';
import { loadEnv, connectDB } from './db.ts';
import { ChangeCheck, Dependency, Service, type ServiceDocument } from './models.ts';
import { computeBlastRadius, wouldCreateCycle } from './impact.ts';

interface SeedServiceInput {
  name: string;
  slug: string;
  tier: ServiceTier;
  ownerName: string;
  ownerEmail: string;
  runbookUrl: string;
  description: string;
  envKeys: string[];
}

const SEED_SERVICES: SeedServiceInput[] = [
  {
    name: 'User DB',
    slug: 'user-db',
    tier: 'critical',
    ownerName: 'Rohan Kulkarni',
    ownerEmail: 'rohan.kulkarni@blastradius.dev',
    runbookUrl: 'https://runbooks.internal.example/user-db',
    description: 'Primary PostgreSQL cluster storing core user identity, credentials, and verification state.',
    envKeys: ['USER_DB_URL', 'USER_DB_REPLICA_URL'],
  },
  {
    name: 'Redis Cache',
    slug: 'redis-cache',
    tier: 'critical',
    ownerName: 'Meera Rao',
    ownerEmail: 'meera.rao@blastradius.dev',
    runbookUrl: 'https://runbooks.internal.example/redis-cache',
    description: 'Low-latency session, rate-limit, and cart cache cluster.',
    envKeys: ['REDIS_URL', 'REDIS_TLS_ENABLED'],
  },
  {
    name: 'Auth Service',
    slug: 'auth-service',
    tier: 'critical',
    ownerName: 'Aarav Mehta',
    ownerEmail: 'aarav.mehta@blastradius.dev',
    runbookUrl: 'https://runbooks.internal.example/auth-service',
    description: 'JWT issuance, OAuth token exchange, and session introspection service.',
    envKeys: ['JWT_PRIVATE_KEY', 'AUTH_TOKEN_TTL'],
  },
  {
    name: 'Billing API',
    slug: 'billing-api',
    tier: 'critical',
    ownerName: 'Priya Nair',
    ownerEmail: 'priya.nair@blastradius.dev',
    runbookUrl: 'https://runbooks.internal.example/billing-api',
    description: 'Subscription ledger, invoice generation, and payment gateway orchestrator.',
    envKeys: ['STRIPE_SECRET_KEY', 'BILLING_WEBHOOK_SECRET'],
  },
  {
    name: 'Checkout Web',
    slug: 'checkout-web',
    tier: 'critical',
    ownerName: 'Neha Iyer',
    ownerEmail: 'neha.iyer@blastradius.dev',
    runbookUrl: 'https://runbooks.internal.example/checkout-web',
    description: 'Customer-facing checkout BFF and order confirmation storefront.',
    envKeys: ['CHECKOUT_PUBLIC_URL', 'ANALYTICS_WRITE_KEY'],
  },
  {
    name: 'Order Worker',
    slug: 'order-worker',
    tier: 'standard',
    ownerName: 'Kabir Shah',
    ownerEmail: 'kabir.shah@blastradius.dev',
    runbookUrl: 'https://runbooks.internal.example/order-worker',
    description: 'Asynchronous fulfillment consumer processing paid order events.',
    envKeys: ['ORDER_QUEUE_URL'],
  },
  {
    name: 'Notification Worker',
    slug: 'notification-worker',
    tier: 'standard',
    ownerName: 'Diya Verma',
    ownerEmail: 'diya.verma@blastradius.dev',
    runbookUrl: 'https://runbooks.internal.example/notification-worker',
    description: 'Transactional email, SMS, and webhook delivery dispatcher.',
    envKeys: ['SMTP_HOST', 'WEBHOOK_SIGNING_KEY'],
  },
  {
    name: 'Admin Portal',
    slug: 'admin-portal',
    tier: 'internal',
    ownerName: 'Vikram Joshi',
    ownerEmail: 'vikram.joshi@blastradius.dev',
    runbookUrl: 'https://runbooks.internal.example/admin-portal',
    description: 'Internal operations dashboard for support and account overrides.',
    envKeys: ['ADMIN_ALLOWED_EMAILS'],
  },
  {
    name: 'Webhook Gateway',
    slug: 'webhook-gateway',
    tier: 'standard',
    ownerName: 'Arjun Das',
    ownerEmail: 'arjun.das@blastradius.dev',
    runbookUrl: '',
    description: 'Outbound customer webhook fanout and retry router.',
    envKeys: ['WEBHOOK_MAX_RETRIES'],
  },
  {
    name: 'Analytics Ingest',
    slug: 'analytics-ingest',
    tier: 'internal',
    ownerName: 'Ananya Sen',
    ownerEmail: 'ananya.sen@blastradius.dev',
    runbookUrl: '',
    description: 'Event ingestion pipeline feeding product telemetry warehouse.',
    envKeys: ['ANALYTICS_BATCH_SIZE'],
  },
];

const SEED_EDGES: Array<[string, string, DependencyType, DependencyCriticality]> = [
  ['user-db', 'auth-service', 'db', 'hard'],
  ['user-db', 'billing-api', 'db', 'hard'],
  ['redis-cache', 'auth-service', 'db', 'soft'],
  ['redis-cache', 'checkout-web', 'db', 'soft'],
  ['auth-service', 'checkout-web', 'http', 'hard'],
  ['billing-api', 'checkout-web', 'http', 'hard'],
  ['auth-service', 'admin-portal', 'http', 'hard'],
  ['billing-api', 'webhook-gateway', 'queue', 'soft'],
  ['billing-api', 'order-worker', 'queue', 'hard'],
  ['checkout-web', 'order-worker', 'queue', 'hard'],
  ['order-worker', 'notification-worker', 'queue', 'soft'],
  ['order-worker', 'analytics-ingest', 'queue', 'soft'],
  ['webhook-gateway', 'notification-worker', 'http', 'soft'],
  ['checkout-web', 'analytics-ingest', 'env', 'soft'],
];

export async function seedDatabase(): Promise<{ serviceCount: number; edgeCount: number }> {
  const serviceBySlug = new Map<string, ServiceDocument>();

  for (const svcData of SEED_SERVICES) {
    const doc = await Service.findOneAndUpdate(
      { slug: svcData.slug },
      { $set: svcData },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    ).lean();
    if (doc) {
      serviceBySlug.set(doc.slug, doc);
    }
  }

  const existingEdges = await Dependency.find().lean();
  for (const [fromSlug, toSlug, type, criticality] of SEED_EDGES) {
    const fromSvc = serviceBySlug.get(fromSlug);
    const toSvc = serviceBySlug.get(toSlug);
    if (!fromSvc || !toSvc) continue;

    const alreadyExists = existingEdges.some(
      (e) =>
        String(e.fromServiceId) === String(fromSvc._id) &&
        String(e.toServiceId) === String(toSvc._id)
    );
    if (alreadyExists) continue;

    const cycleCheck = wouldCreateCycle(existingEdges, fromSvc._id, toSvc._id);
    if (cycleCheck.cycle) {
      throw new Error(`Seed graph contains an unexpected cycle on ${fromSlug} -> ${toSlug}`);
    }

    const created = await Dependency.create({
      fromServiceId: fromSvc._id,
      toServiceId: toSvc._id,
      type,
      criticality,
    });
    existingEdges.push(created.toObject());
  }

  const userDb = serviceBySlug.get('user-db');
  if (userDb) {
    const existingCheck = await ChangeCheck.findOne({ serviceId: userDb._id });
    if (!existingCheck) {
      const allServices = Array.from(serviceBySlug.values());
      const report = computeBlastRadius(allServices, existingEdges, userDb._id);
      if (report) {
        await ChangeCheck.create({
          serviceId: userDb._id,
          summary: 'Add composite index on users.email_verified',
          affectedCount: report.affectedCount,
          riskScore: report.riskScore,
          riskLevel: report.riskLevel,
          missingOwners: report.missingOwners,
          status: 'pending',
        });
      }
    }
  }

  return { serviceCount: serviceBySlug.size, edgeCount: existingEdges.length };
}

async function seedCli() {
  const env = loadEnv({ exitOnMissingMongo: true });
  await connectDB(env.mongodbUri, { exitOnError: true });
  const { serviceCount, edgeCount } = await seedDatabase();
  console.log(`[BlastRadius] Seed complete: ${serviceCount} services, ${edgeCount} dependency edges.`);
  await mongoose.disconnect();
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  seedCli().catch(async (err) => {
    console.error('[BlastRadius] Seed failed:', err);
    await mongoose.disconnect();
    process.exit(1);
  });
}
