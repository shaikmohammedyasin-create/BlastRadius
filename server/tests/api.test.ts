import { afterAll, afterEach, beforeAll, describe, expect, test } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../app.ts';
import { ChangeCheck, Dependency, Service } from '../models.ts';

let mongoServer: MongoMemoryServer | undefined;
const app = createApp({ clientOrigin: 'http://localhost:5173', mountNotFound: true });

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterEach(async () => {
  await Promise.all([
    Service.deleteMany({}),
    Dependency.deleteMany({}),
    ChangeCheck.deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('BlastRadius REST API integration tests', () => {
  test('7. GET /api/health returns 200 ok when MongoDB is connected', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
  });

  test('8. POST /api/services creates service (201), rejects javascript: URL (400), rejects duplicate (409)', async () => {
    const validPayload = {
      name: 'Auth Service',
      tier: 'critical',
      ownerName: 'Aarav Mehta',
      ownerEmail: 'aarav@blastradius.dev',
      runbookUrl: 'https://runbooks.internal.example/auth-service',
    };

    const created = await request(app).post('/api/services').send(validPayload);
    expect(created.status).toBe(201);
    expect(created.body.service.slug).toBe('auth-service');

    const fetched = await request(app).get(`/api/services/${created.body.service._id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.service.slug).toBe('auth-service');
    expect(fetched.body.service.upstreamCount).toBe(0);
    expect(fetched.body.service.downstreamCount).toBe(0);

    const xssAttempt = await request(app)
      .post('/api/services')
      .send({
        name: 'Evil Service',
        tier: 'standard',
        runbookUrl: 'javascript:alert(1)',
      });
    expect(xssAttempt.status).toBe(400);
    expect(xssAttempt.body.error.code).toBe('VALIDATION_ERROR');

    const duplicate = await request(app).post('/api/services').send(validPayload);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DUPLICATE_RESOURCE');
  });

  test('9. POST /api/dependencies creates edge (201), rejects self-loop (409), rejects cycle (409)', async () => {
    const [svcA, svcB, svcC] = await Service.create([
      { name: 'Service A', slug: 'service-a', tier: 'critical' },
      { name: 'Service B', slug: 'service-b', tier: 'standard' },
      { name: 'Service C', slug: 'service-c', tier: 'internal' },
    ]);

    const edge1 = await request(app).post('/api/dependencies').send({
      fromServiceId: String(svcA._id),
      toServiceId: String(svcB._id),
      type: 'http',
      criticality: 'hard',
    });
    expect(edge1.status).toBe(201);

    const edge2 = await request(app).post('/api/dependencies').send({
      fromServiceId: String(svcB._id),
      toServiceId: String(svcC._id),
      type: 'queue',
      criticality: 'soft',
    });
    expect(edge2.status).toBe(201);

    const listed = await request(app).get('/api/dependencies');
    expect(listed.status).toBe(200);
    expect(listed.body.dependencies).toHaveLength(2);

    const selfLoop = await request(app).post('/api/dependencies').send({
      fromServiceId: String(svcA._id),
      toServiceId: String(svcA._id),
      type: 'http',
      criticality: 'hard',
    });
    expect(selfLoop.status).toBe(409);
    expect(selfLoop.body.error.code).toBe('SELF_LOOP_DEPENDENCY');

    const cycle = await request(app).post('/api/dependencies').send({
      fromServiceId: String(svcC._id),
      toServiceId: String(svcA._id),
      type: 'http',
      criticality: 'hard',
    });
    expect(cycle.status).toBe(409);
    expect(cycle.body.error.code).toBe('CIRCULAR_DEPENDENCY');
  });

  test('10. GET /api/services/:id/impact returns accurate deduplicated BFS & riskScore', async () => {
    const [root, left, right, leaf] = await Service.create([
      { name: 'User DB', slug: 'user-db', tier: 'critical', ownerName: 'Rohan', ownerEmail: 'r@x.dev', runbookUrl: 'https://r.dev/u' },
      { name: 'Auth API', slug: 'auth-api', tier: 'critical', ownerName: 'Aarav', ownerEmail: 'a@x.dev', runbookUrl: 'https://r.dev/a' },
      { name: 'Billing API', slug: 'billing-api', tier: 'critical', ownerName: 'Priya', ownerEmail: 'p@x.dev', runbookUrl: 'https://r.dev/b' },
      { name: 'Checkout Web', slug: 'checkout-web', tier: 'critical', ownerName: 'Neha', ownerEmail: 'n@x.dev', runbookUrl: 'https://r.dev/c' },
    ]);

    await Dependency.create([
      { fromServiceId: root._id, toServiceId: left._id, type: 'db', criticality: 'hard' },
      { fromServiceId: root._id, toServiceId: right._id, type: 'db', criticality: 'hard' },
      { fromServiceId: left._id, toServiceId: leaf._id, type: 'http', criticality: 'hard' },
      { fromServiceId: right._id, toServiceId: leaf._id, type: 'http', criticality: 'hard' },
    ]);

    const res = await request(app).get(`/api/services/${root._id}/impact`);
    expect(res.status).toBe(200);
    expect(res.body.affectedCount).toBe(3);
    expect(res.body.directCount).toBe(2);
    expect(res.body.transitiveCount).toBe(1);
    expect(res.body.riskScore).toBeGreaterThan(0);
  });

  test('11. GET /api/services/:id/impact returns 400 on invalid ObjectId and 404 on nonexistent ID', async () => {
    const invalidRes = await request(app).get('/api/services/not-an-object-id/impact');
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe('INVALID_OBJECT_ID');

    const missingId = new mongoose.Types.ObjectId();
    const missingRes = await request(app).get(`/api/services/${missingId}/impact`);
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('NOT_FOUND');
  });

  test('12. POST /api/services/:id/change-checks returns 201 and persists snapshot in MongoDB', async () => {
    const root = await Service.create({
      name: 'Redis Cache',
      slug: 'redis-cache',
      tier: 'critical',
      ownerName: 'Meera',
      ownerEmail: 'meera@x.dev',
      runbookUrl: 'https://r.dev/redis',
    });

    const createCheck = await request(app)
      .post(`/api/services/${root._id}/change-checks`)
      .send({ summary: 'Increase maxmemory-policy eviction window', status: 'approved' });

    expect(createCheck.status).toBe(201);
    expect(createCheck.body.changeCheck.summary).toBe(
      'Increase maxmemory-policy eviction window'
    );
    expect(createCheck.body.changeCheck.status).toBe('approved');

    const impactAfter = await request(app).get(`/api/services/${root._id}/impact`);
    expect(impactAfter.status).toBe(200);
    expect(impactAfter.body.recentChangeChecks).toHaveLength(1);
  });
});
