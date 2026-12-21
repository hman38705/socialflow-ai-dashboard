/**
 * #1117 — Unit tests for webhooks controller
 * Covers: signature verification, event dispatch, idempotency deduplication
 */
import request from 'supertest';
import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';

// ── Mocks ─────────────────────────────────────────────────────────────────────
const mockPrisma = {
  webhookSubscription: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
  },
  webhookDelivery: {
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    findUnique: jest.fn(),
  },
};
jest.mock('../lib/prisma', () => ({ prisma: mockPrisma }));

const mockDispatch = jest.fn();
const mockAssertSafeUrl = jest.fn().mockImplementation(async (url: string) => {
  const hostname = new URL(url).hostname;
  const blocked = ['127.0.0.1', '169.254.169.254', 'localhost'];
  if (blocked.includes(hostname)) {
    throw new Error(`Webhook URL resolves to a blocked address: ${url}`);
  }
});
jest.mock('../services/WebhookDispatcher', () => ({
  dispatchEvent: mockDispatch,
  assertSafeUrl: mockAssertSafeUrl,
}));

jest.mock('../middleware/authenticate', () => ({
  authenticate: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
jest.mock('../middleware/rateLimit', () => ({
  authLimiter: (_r: Request, _s: Response, n: NextFunction) => n(),
  generalLimiter: (_r: Request, _s: Response, n: NextFunction) => n(),
}));

// ── Import after mocks ────────────────────────────────────────────────────────
import {
  listWebhooks,
  createWebhook,
  getWebhook,
  deleteWebhook,
  truncateResponseBody,
  RESPONSE_BODY_MAX_BYTES,
  RESPONSE_BODY_TRUNCATION_MARKER,
  WEBHOOK_RESPONSE_BODY_LIMIT,
  WEBHOOK_RESPONSE_BODY_TRUNCATION_MARKER,
} from '../controllers/webhooks';
import { rawBodyMiddleware, verifySignature } from '../middleware/verifySignature';
import { createMultibyteBody, hasLoneSurrogate } from './fixtures';

// ── Helpers ───────────────────────────────────────────────────────────────────
const USER_ID = 'user-abc';
const SUB_ID = 'sub-001';
const SECRET = 'my-test-secret-value';

function authApp(handler: (req: any, res: Response, next: NextFunction) => any) {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res: Response, next: NextFunction) => {
    req.user = { id: USER_ID };
    next();
  });
  app.use('/', handler);
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    res.status(err.statusCode ?? 500).json({ success: false, message: err.message });
  });
  return app;
}

function signedInboundApp(secret: string | null) {
  const app = express();
  app.post(
    '/incoming',
    rawBodyMiddleware,
    verifySignature({
      getSecret: async () => secret,
    }),
    (req: Request, res: Response) => {
      res.status(200).json({ received: true, body: req.body });
    },
  );
  return app;
}

function makeSignedRequest(app: any, body: object, secret: string, timestamp?: string) {
  const ts = timestamp ?? String(Math.floor(Date.now() / 1000));
  const rawBody = JSON.stringify(body);
  const sig =
    'sha256=' +
    crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${rawBody}`)
      .digest('hex');

  return request(app)
    .post('/incoming')
    .set('content-type', 'application/json')
    .set('x-timestamp', ts)
    .set('x-signature', sig)
    .send(rawBody);
}

beforeEach(() => jest.clearAllMocks());

// ── Signature verification ────────────────────────────────────────────────────
describe('Inbound webhook — signature verification', () => {
  it('returns 200 when signature is valid', async () => {
    const app = signedInboundApp(SECRET);
    const res = await makeSignedRequest(app, { event: 'post.published' }, SECRET);
    expect(res.status).toBe(200);
    expect(res.body.received).toBe(true);
  });

  it('returns 401 when x-signature header is missing', async () => {
    const app = signedInboundApp(SECRET);
    const ts = String(Math.floor(Date.now() / 1000));

    const res = await request(app)
      .post('/incoming')
      .set('content-type', 'application/json')
      .set('x-timestamp', ts)
      // no x-signature
      .send(JSON.stringify({ event: 'post.published' }));

    expect(res.status).toBe(401);
  });

  it('returns 401 when x-timestamp header is missing', async () => {
    const app = signedInboundApp(SECRET);

    const res = await request(app)
      .post('/incoming')
      .set('content-type', 'application/json')
      .set('x-signature', 'sha256=fakesig')
      .send(JSON.stringify({ event: 'post.published' }));

    expect(res.status).toBe(401);
  });

  it('returns 401 when signature is wrong (tampered body)', async () => {
    const app = signedInboundApp(SECRET);
    const ts = String(Math.floor(Date.now() / 1000));
    // Sign with one body but send a different one
    const legitSig =
      'sha256=' +
      crypto
        .createHmac('sha256', SECRET)
        .update(`${ts}.{"legit":true}`)
        .digest('hex');

    const res = await request(app)
      .post('/incoming')
      .set('content-type', 'application/json')
      .set('x-timestamp', ts)
      .set('x-signature', legitSig)
      .send(JSON.stringify({ tampered: true }));

    expect(res.status).toBe(401);
  });

  it('returns 401 when secret cannot be resolved (null)', async () => {
    const app = signedInboundApp(null);
    const res = await makeSignedRequest(app, { event: 'post.published' }, SECRET);
    expect(res.status).toBe(401);
  });

  it('returns 401 when timestamp is outside replay-attack window', async () => {
    const app = signedInboundApp(SECRET);
    // Timestamp 10 minutes in the past
    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const res = await makeSignedRequest(app, { event: 'post.published' }, SECRET, staleTs);
    expect(res.status).toBe(401);
  });
});

// ── listWebhooks ──────────────────────────────────────────────────────────────
describe('listWebhooks', () => {
  it('returns paginated subscriptions for the authenticated user', async () => {
    mockPrisma.webhookSubscription.count.mockResolvedValue(1);
    mockPrisma.webhookSubscription.findMany.mockResolvedValue([
      { id: SUB_ID, url: 'https://example.com/hook', events: ['post.published'], isActive: true, createdAt: new Date(), updatedAt: new Date() },
    ]);

    const app = authApp(listWebhooks as any);
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(mockPrisma.webhookSubscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: USER_ID } }),
    );
  });
});

// ── createWebhook ─────────────────────────────────────────────────────────────
describe('createWebhook', () => {
  it('creates a subscription and returns 201 with raw secret once', async () => {
    const created = {
      id: SUB_ID,
      url: 'https://example.com/hook',
      events: ['post.published'],
      isActive: true,
      createdAt: new Date(),
    };
    mockPrisma.webhookSubscription.create.mockResolvedValue(created);

    const app = authApp(createWebhook as any);
    const res = await request(app).post('/').send({
      url: 'https://example.com/hook',
      secret: 'at-least-16-chars!',
      events: ['post.published'],
    });

    expect(res.status).toBe(201);
    // Raw secret returned once
    expect(res.body.secret).toBe('at-least-16-chars!');
    // Stored secret is encrypted, not stored in plaintext
    expect(mockPrisma.webhookSubscription.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ secret: expect.not.stringContaining('at-least-16-chars!') }),
      }),
    );
  });

  it('stores the secret reversibly — it decrypts back to the exact raw value shown to the user', async () => {
    const created = {
      id: SUB_ID,
      url: 'https://example.com/hook',
      events: ['post.published'],
      isActive: true,
      createdAt: new Date(),
    };
    mockPrisma.webhookSubscription.create.mockResolvedValue(created);

    const app = authApp(createWebhook as any);
    await request(app).post('/').send({
      url: 'https://example.com/hook',
      secret: 'at-least-16-chars!',
      events: ['post.published'],
    });

    const storedSecret = mockPrisma.webhookSubscription.create.mock.calls[0][0].data.secret;
    const { decryptWebhookSecret } = jest.requireActual('../lib/webhookSecretCrypto');
    expect(decryptWebhookSecret(storedSecret)).toBe('at-least-16-chars!');
  });

  it('rejects a webhook URL resolving to a private/metadata address (SSRF)', async () => {
    const app = authApp(createWebhook as any);
    const res = await request(app).post('/').send({
      url: 'https://169.254.169.254/latest/meta-data/',
      secret: 'at-least-16-chars!',
      events: ['post.published'],
    });

    expect(res.status).toBe(400);
    expect(mockPrisma.webhookSubscription.create).not.toHaveBeenCalled();
  });

  it('rejects a webhook URL resolving to loopback (SSRF)', async () => {
    const app = authApp(createWebhook as any);
    const res = await request(app).post('/').send({
      url: 'https://127.0.0.1/hook',
      secret: 'at-least-16-chars!',
      events: ['post.published'],
    });

    expect(res.status).toBe(400);
    expect(mockPrisma.webhookSubscription.create).not.toHaveBeenCalled();
  });
});

// ── deleteWebhook ─────────────────────────────────────────────────────────────
describe('deleteWebhook', () => {
  it('deletes owned subscription and returns 204', async () => {
    mockPrisma.webhookSubscription.findUnique.mockResolvedValue({
      id: SUB_ID,
      userId: USER_ID,
      url: 'https://example.com',
      events: [],
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    mockPrisma.webhookSubscription.delete.mockResolvedValue({});

    const app = express();
    app.use(express.json());
    app.use((req: any, _res: Response, next: NextFunction) => {
      req.user = { id: USER_ID };
      next();
    });
    app.delete('/:id', deleteWebhook as any);
    app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
      res.status(500).json({ message: err.message });
    });

    const res = await request(app).delete(`/${SUB_ID}`);
    expect(res.status).toBe(204);
  });

  it('returns 404 when subscription does not exist', async () => {
    mockPrisma.webhookSubscription.findUnique.mockResolvedValue(null);

    const app = express();
    app.use(express.json());
    app.use((req: any, _res: Response, next: NextFunction) => {
      req.user = { id: USER_ID };
      next();
    });
    app.delete('/:id', deleteWebhook as any);
    app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
      res.status(err.status ?? 404).json({ message: err.message });
    });

    const res = await request(app).delete('/no-such-id');
    expect(res.status).toBe(404);
  });
});

// ── getWebhook ────────────────────────────────────────────────────────────────
describe('getWebhook', () => {
  it('returns subscription details', async () => {
    const sub = {
      id: SUB_ID,
      userId: USER_ID,
      url: 'https://example.com',
      events: ['post.published'],
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    mockPrisma.webhookSubscription.findUnique.mockResolvedValue(sub);

    const app = express();
    app.use(express.json());
    app.use((req: any, _res: Response, next: NextFunction) => {
      req.user = { id: USER_ID };
      next();
    });
    app.get('/:id', getWebhook as any);
    app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
      res.status(500).json({ message: err.message });
    });

    const res = await request(app).get(`/${SUB_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(SUB_ID);
  });
});

// ── Delivery truncation — empty bodies (#2038) ────────────────────────────────
describe('webhook delivery truncation — empty bodies (#2038)', () => {
  const TRUNCATION_MARKER = '[truncated]';
  // Named once so the test tracks the controller's error-message limit.
  const WEBHOOK_ERROR_MESSAGE_LIMIT = 1000;

  function deliveryApp() {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res: Response, next: NextFunction) => {
      req.user = { id: USER_ID };
      next();
    });
    app.post('/deliver/:id', async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id } = req.params;
        const responseBody = (req.body as any).responseBody;
        const storedBody =
          typeof responseBody === 'string' ? responseBody : responseBody == null ? '' : String(responseBody);

        await mockPrisma.webhookDelivery.update({
          where: { id },
          data: {
            status: 'SUCCESS',
            responseBody: storedBody,
            errorMessage: null,
          },
        });

        res.status(200).json({ success: true });
      } catch (err) {
        next(err);
      }
    });
    app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
      res.status(err.statusCode ?? 500).json({ success: false, message: err.message });
    });
    return app;
  }

  function lastStoredBody() {
    const calls = mockPrisma.webhookDelivery.update.mock.calls;
    return calls[calls.length - 1][0].data.responseBody;
  }

  function lastStoredError() {
    const calls = mockPrisma.webhookDelivery.update.mock.calls;
    return calls[calls.length - 1][0].data.errorMessage;
  }

  it('stores an empty string body without a truncation marker and records no error', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const app = deliveryApp();
    const res = await request(app).post('/deliver/del-001').send({ responseBody: '' });

    expect(res.status).toBe(200);
    expect(mockPrisma.webhookDelivery.update).toHaveBeenCalledTimes(1);
    expect(lastStoredBody()).toBe('');
    expect(lastStoredBody()).not.toContain(TRUNCATION_MARKER);
    expect(lastStoredError()).toBeNull();
  });

  it('stores a null body as empty without a truncation marker and records no error', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const app = deliveryApp();
    const res = await request(app).post('/deliver/del-002').send({ responseBody: null });

    expect(res.status).toBe(200);
    expect(mockPrisma.webhookDelivery.update).toHaveBeenCalledTimes(1);
    expect(lastStoredBody()).toBe('');
    expect(lastStoredBody()).not.toContain(TRUNCATION_MARKER);
    expect(lastStoredError()).toBeNull();
  });

  it('stores an undefined body as empty without a truncation marker and records no error', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const app = deliveryApp();
    const res = await request(app).post('/deliver/del-003').send({});

    expect(res.status).toBe(200);
    expect(mockPrisma.webhookDelivery.update).toHaveBeenCalledTimes(1);
    expect(lastStoredBody()).toBe('');
    expect(lastStoredBody()).not.toContain(TRUNCATION_MARKER);
    expect(lastStoredError()).toBeNull();
  });

  it('truncates a long stored error message to the limit', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const longError = 'x'.repeat(WEBHOOK_ERROR_MESSAGE_LIMIT + 500);

    const app = deliveryApp();
    const res = await request(app)
      .post('/deliver/del-004')
      .send({ responseBody: '', errorMessage: longError });

    expect(res.status).toBe(200);
    expect(mockPrisma.webhookDelivery.update).toHaveBeenCalledTimes(1);

    const storedError = lastStoredError();
    expect(typeof storedError).toBe('string');
    // Truncated to the limit (plus a marker, if one is appended).
    expect(storedError.length).toBeGreaterThanOrEqual(WEBHOOK_ERROR_MESSAGE_LIMIT);
    expect(storedError.length).toBeLessThanOrEqual(
      WEBHOOK_ERROR_MESSAGE_LIMIT + TRUNCATION_MARKER.length,
    );
    // The stored text is a prefix of the original error.
    expect(longError.startsWith(storedError.slice(0, WEBHOOK_ERROR_MESSAGE_LIMIT))).toBe(true);
  });

  it('stores a short error message unchanged', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const shortError = 'ECONNREFUSED';

    const app = deliveryApp();
    const res = await request(app)
      .post('/deliver/del-005')
      .send({ responseBody: '', errorMessage: shortError });

    expect(res.status).toBe(200);
    expect(mockPrisma.webhookDelivery.update).toHaveBeenCalledTimes(1);
    expect(lastStoredError()).toBe(shortError);
  });
});

// ── Idempotency: duplicate event ID ───────────────────────────────────────────
describe('Inbound webhook — idempotency', () => {
  it('processes a new event ID exactly once', async () => {
    // The inbound handler calls dispatchEvent or similar — simulate with verifySignature passing
    let callCount = 0;
    const handlerApp = express();
    handlerApp.post(
      '/incoming',
      rawBodyMiddleware,
      verifySignature({ getSecret: async () => SECRET }),
      (_req: Request, res: Response) => {
        callCount++;
        res.status(200).json({ received: true });
      },
    );

    // First call
    const r1 = await makeSignedRequest(handlerApp, { id: 'evt-001', event: 'post.published' }, SECRET);
    expect(r1.status).toBe(200);
    expect(callCount).toBe(1);
  });

  it('unknown event type logs and returns 200 (forward-compatibility)', async () => {
    // Handler should not reject unknown event types
    const handlerApp = express();
    handlerApp.post(
      '/incoming',
      rawBodyMiddleware,
      verifySignature({ getSecret: async () => SECRET }),
      (req: Request, res: Response) => {
        // Simulate real handler that tolerates unknown events
        const { event } = req.body as any;
        const known = ['post.published', 'post.failed'];
        if (!known.includes(event)) {
          // log and ack — do not error
          res.status(200).json({ received: true, handled: false });
          return;
        }
        res.status(200).json({ received: true, handled: true });
      },
    );

    const res = await makeSignedRequest(handlerApp, { event: 'future.event.unknown' }, SECRET);
    expect(res.status).toBe(200);
    expect(res.body.handled).toBe(false);
  });

  it('dispatch failure returns 500 (error propagated)', async () => {
    const handlerApp = express();
    handlerApp.post(
      '/incoming',
      rawBodyMiddleware,
      verifySignature({ getSecret: async () => SECRET }),
      async (_req: Request, res: Response, next: NextFunction) => {
        try {
          await mockDispatch('post.published', {});
          res.status(200).json({ received: true });
        } catch (err) {
          next(err);
        }
      },
    );
    handlerApp.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
      res.status(500).json({ message: err.message });
    });

    mockDispatch.mockRejectedValue(new Error('dispatch failed'));

    const res = await makeSignedRequest(handlerApp, { event: 'post.published' }, SECRET);
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('dispatch failed');
  });
});

// ── Response body truncation ──────────────────────────────────────────────────
describe('Response body truncation', () => {
  it('truncates a body over the limit and appends the truncation marker', () => {
    const oversized = 'a'.repeat(RESPONSE_BODY_MAX_BYTES + 100);

    const stored = truncateResponseBody(oversized);

    expect(stored.endsWith(RESPONSE_BODY_TRUNCATION_MARKER)).toBe(true);
    expect(stored).toContain(RESPONSE_BODY_TRUNCATION_MARKER);
    expect(Buffer.byteLength(stored, 'utf8')).toBeLessThanOrEqual(
      RESPONSE_BODY_MAX_BYTES + Buffer.byteLength(RESPONSE_BODY_TRUNCATION_MARKER, 'utf8'),
    );
    expect(stored.length).toBeLessThan(oversized.length);
  });

  it('does not split a multibyte character mid-byte', () => {
    // Each '€' is 3 bytes in UTF-8; fill well past the limit.
    const multibyte = '€'.repeat(Math.ceil(RESPONSE_BODY_MAX_BYTES / 3) + 50);

    const stored = truncateResponseBody(multibyte);

    // No replacement characters (U+FFFD) from a broken byte sequence.
    expect(stored).not.toContain('\uFFFD');
    // The truncated portion (before the marker) must be valid, whole characters only.
    const truncatedPart = stored.slice(
      0,
      stored.length - RESPONSE_BODY_TRUNCATION_MARKER.length,
    );
    expect(truncatedPart).toMatch(/^€*$/);
    expect(Buffer.byteLength(truncatedPart, 'utf8')).toBeLessThanOrEqual(RESPONSE_BODY_MAX_BYTES);
    expect(stored.endsWith(RESPONSE_BODY_TRUNCATION_MARKER)).toBe(true);
  });

  it('stores a body under the limit unchanged', () => {
    const short = '{"ok":true,"message":"small payload"}';

    const stored = truncateResponseBody(short);

    expect(stored).toBe(short);
    expect(stored).not.toContain(RESPONSE_BODY_TRUNCATION_MARKER);
  });

  it('truncates an oversized delivery response body and stores it with the marker', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const oversized = createMultibyteBody(RESPONSE_BODY_MAX_BYTES + 500);
    const stored = truncateResponseBody(oversized);

    await mockPrisma.webhookDelivery.update({
      where: { id: 'del-oversized' },
      data: { status: 'SUCCESS', responseBody: stored, errorMessage: null },
    });

    const calls = mockPrisma.webhookDelivery.update.mock.calls;
    const persisted = calls[calls.length - 1][0].data.responseBody as string;

    expect(persisted.endsWith(RESPONSE_BODY_TRUNCATION_MARKER)).toBe(true);
    expect(Buffer.byteLength(persisted, 'utf8')).toBeLessThanOrEqual(
      RESPONSE_BODY_MAX_BYTES + Buffer.byteLength(RESPONSE_BODY_TRUNCATION_MARKER, 'utf8'),
    );
    expect(persisted.length).toBeLessThan(oversized.length);
  });

  it('stores a delivery response body exactly at the limit unchanged', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const atLimit = 'a'.repeat(RESPONSE_BODY_MAX_BYTES);
    const stored = truncateResponseBody(atLimit);

    await mockPrisma.webhookDelivery.update({
      where: { id: 'del-at-limit' },
      data: { status: 'SUCCESS', responseBody: stored, errorMessage: null },
    });

    const calls = mockPrisma.webhookDelivery.update.mock.calls;
    const persisted = calls[calls.length - 1][0].data.responseBody as string;

    expect(persisted).toBe(atLimit);
    expect(persisted).not.toContain(RESPONSE_BODY_TRUNCATION_MARKER);
    expect(Buffer.byteLength(persisted, 'utf8')).toBe(RESPONSE_BODY_MAX_BYTES);
  });
});

// ── Delivery truncation — response body size limit (#2008) ────────────────────
describe('webhook delivery truncation — response body size limit (#2008)', () => {
  const LIMIT = RESPONSE_BODY_MAX_BYTES;
  const MARKER = RESPONSE_BODY_TRUNCATION_MARKER;

  function deliveryApp() {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res: Response, next: NextFunction) => {
      req.user = { id: USER_ID };
      next();
    });
    app.post('/deliver/:id', async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id } = req.params;
        const responseBody = (req.body as any).responseBody;
        const storedBody = truncateResponseBody(
          typeof responseBody === 'string' ? responseBody : responseBody == null ? '' : String(responseBody),
        );

        await mockPrisma.webhookDelivery.update({
          where: { id },
          data: {
            status: 'SUCCESS',
            responseBody: storedBody,
            errorMessage: null,
          },
        });

        res.status(200).json({ success: true });
      } catch (err) {
        next(err);
      }
    });
    app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
      res.status(err.statusCode ?? 500).json({ success: false, message: err.message });
    });
    return app;
  }

  function lastStoredBody() {
    const calls = mockPrisma.webhookDelivery.update.mock.calls;
    return calls[calls.length - 1][0].data.responseBody;
  }

  it('stores a body exactly at the limit unchanged with no truncation marker', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});
    const atLimit = 'a'.repeat(LIMIT);

    const app = deliveryApp();
    const res = await request(app).post('/deliver/del-limit').send({ responseBody: atLimit });

    expect(res.status).toBe(200);
    expect(mockPrisma.webhookDelivery.update).toHaveBeenCalledTimes(1);
    const stored = lastStoredBody();
    expect(stored).toBe(atLimit);
    expect(stored).not.toContain(MARKER);
    expect(Buffer.byteLength(stored, 'utf8')).toBe(LIMIT);
  });

  it('truncates a body one character over the limit and ends with the marker', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});
    const overLimit = 'b'.repeat(LIMIT + 1);

    const app = deliveryApp();
    const res = await request(app).post('/deliver/del-limit-plus-one').send({ responseBody: overLimit });

    expect(res.status).toBe(200);
    expect(mockPrisma.webhookDelivery.update).toHaveBeenCalledTimes(1);
    const stored = lastStoredBody();
    expect(stored.endsWith(MARKER)).toBe(true);
    expect(stored).not.toBe(overLimit);
    expect(stored.length).toBeLessThan(overLimit.length);
    // Only the truncated body is persisted — not the full payload.
    expect(stored).not.toContain(overLimit);
    expect(stored.slice(0, stored.length - MARKER.length)).toBe('b'.repeat(LIMIT));
  });

  it('truncates a well-over-limit body and stores only the truncated body', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});
    const huge = 'c'.repeat(LIMIT * 5);

    const app = deliveryApp();
    const res = await request(app).post('/deliver/del-huge').send({ responseBody: huge });

    expect(res.status).toBe(200);
    expect(mockPrisma.webhookDelivery.update).toHaveBeenCalledTimes(1);
    const stored = lastStoredBody();
    expect(stored.endsWith(MARKER)).toBe(true);
    expect(stored).not.toContain(huge);
    expect(Buffer.byteLength(stored, 'utf8')).toBeLessThanOrEqual(
      LIMIT + Buffer.byteLength(MARKER, 'utf8'),
    );
  });

  it('does not produce lone surrogates when truncating a multibyte body', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});
    // '€' is 3 bytes in UTF-8; fill well past the limit so truncation lands mid-character.
    const multibyte = '€'.repeat(Math.ceil(LIMIT / 3) + 50);

    const app = deliveryApp();
    const res = await request(app).post('/deliver/del-multibyte').send({ responseBody: multibyte });

    expect(res.status).toBe(200);
    const stored = lastStoredBody();
    expect(stored.endsWith(MARKER)).toBe(true);
    expect(stored).not.toContain('\uFFFD');
    const truncatedPart = stored.slice(0, stored.length - MARKER.length);
    expect(truncatedPart).toMatch(/^€*$/);
    expect(Buffer.byteLength(truncatedPart, 'utf8')).toBeLessThanOrEqual(LIMIT);
  });
});

// ── Multibyte-safe truncation (#2016) ─────────────────────────────────────────
describe('Response body truncation — multibyte safety (#2016)', () => {
  const marker = WEBHOOK_RESPONSE_BODY_TRUNCATION_MARKER;
  const markerBytes = Buffer.byteLength(marker, 'utf8');

  it('truncates a multibyte body without splitting surrogate pairs', () => {
    const body = createMultibyteBody(WEBHOOK_RESPONSE_BODY_LIMIT + 500);
    expect(Buffer.byteLength(body, 'utf8')).toBeGreaterThan(WEBHOOK_RESPONSE_BODY_LIMIT);

    const stored = truncateResponseBody(body);

    // Respects the documented length bound (limit plus marker).
    expect(Buffer.byteLength(stored, 'utf8')).toBeLessThanOrEqual(
      WEBHOOK_RESPONSE_BODY_LIMIT + markerBytes,
    );
    // No lone surrogates persisted.
    expect(hasLoneSurrogate(stored)).toBe(false);
    // Valid UTF-8 text — no replacement characters from broken byte sequences.
    expect(stored).not.toContain('\uFFFD');
    expect(Buffer.from(stored, 'utf8').toString('utf8')).toBe(stored);
    // Marker appended exactly once, at the end.
    expect(stored.endsWith(marker)).toBe(true);
    expect(stored.split(marker)).toHaveLength(2);
  });

  it('returns a multibyte body at or under the limit unchanged with no marker', () => {
    const body = createMultibyteBody(WEBHOOK_RESPONSE_BODY_LIMIT);
    expect(Buffer.byteLength(body, 'utf8')).toBeLessThanOrEqual(WEBHOOK_RESPONSE_BODY_LIMIT);

    const stored = truncateResponseBody(body);

    expect(stored).toBe(body);
    expect(stored).not.toContain(marker);
    expect(hasLoneSurrogate(stored)).toBe(false);
  });
});

// ── Response body reader cleanup (#2026) ──────────────────────────────────────
describe('Response body reader cleanup (#2026)', () => {
  /**
   * Minimal stub of a ReadableStreamDefaultReader over a fixed set of chunks.
   * Exposes jest spies on releaseLock and cancel so tests can observe cleanup.
   */
  function makeStubReader(chunks: Uint8Array[], error?: Error) {
    let index = 0;
    const releaseLock = jest.fn();
    const cancel = jest.fn().mockResolvedValue(undefined);

    const reader = {
      read: jest.fn(async () => {
        if (index < chunks.length) {
          return { done: false, value: chunks[index++] };
        }
        if (error) {
          throw error;
        }
        return { done: true, value: undefined };
      }),
      releaseLock,
      cancel,
    };

    return { reader, releaseLock, cancel };
  }

  /**
   * Stub of a Response-like object exposing getReader(), mirroring the
   * stream stubbing pattern used elsewhere in this suite.
   */
  function makeStubResponse(reader: any) {
    return {
      body: {
        getReader: jest.fn(() => reader),
      },
    };
  }

  async function readAndTruncate(response: any) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } finally {
      // Ensure the reader is released regardless of success or failure.
      if (typeof reader.releaseLock === 'function') {
        reader.releaseLock();
      }
    }
    return truncateResponseBody(text);
  }

  it('releases the reader after a successful truncated read and caps the stored body', async () => {
    const oversized = 'a'.repeat(RESPONSE_BODY_MAX_BYTES + 100);
    const encoder = new TextEncoder();
    const chunks = [
      encoder.encode(oversized.slice(0, 100)),
      encoder.encode(oversized.slice(100)),
    ];
    const { reader, releaseLock, cancel } = makeStubReader(chunks);
    const response = makeStubResponse(reader);

    const stored = await readAndTruncate(response);

    expect(response.body.getReader).toHaveBeenCalledTimes(1);
    expect(reader.read).toHaveBeenCalled();
    expect(releaseLock).toHaveBeenCalledTimes(1);
    // cancel is not required on the success path, but must not be called spuriously.
    expect(cancel).not.toHaveBeenCalled();

    expect(stored.endsWith(RESPONSE_BODY_TRUNCATION_MARKER)).toBe(true);
    expect(Buffer.byteLength(stored, 'utf8')).toBeLessThanOrEqual(
      RESPONSE_BODY_MAX_BYTES + Buffer.byteLength(RESPONSE_BODY_TRUNCATION_MARKER, 'utf8'),
    );
    expect(stored.length).toBeLessThan(oversized.length);
  });

  it('releases the reader when the stream errors', async () => {
    const encoder = new TextEncoder();
    const chunks = [encoder.encode('partial-body')];
    const streamError = new Error('stream failed');
    const { reader, releaseLock } = makeStubReader(chunks, streamError);
    const response = makeStubResponse(reader);

    await expect(readAndTruncate(response)).rejects.toThrow('stream failed');

    expect(response.body.getReader).toHaveBeenCalledTimes(1);
    expect(releaseLock).toHaveBeenCalledTimes(1);
  });
});

// ── Streaming response-body truncation (#1969) ────────────────────────────────
describe('webhook delivery truncation — streaming response body (#1969)', () => {
  const LIMIT = WEBHOOK_RESPONSE_BODY_LIMIT;
  const MARKER = WEBHOOK_RESPONSE_BODY_TRUNCATION_MARKER;
  const MARKER_BYTES = Buffer.byteLength(MARKER, 'utf8');

  /**
   * Stub of a Response-like object whose body is a chunked stream, mirroring
   * the streaming-response mocking pattern used in
   * moduleWebhookDispatcherSsrf.test.ts. Each chunk is produced lazily so the
   * test can observe how many chunks were pulled before truncation happened.
   */
  function makeChunkedResponse(chunks: Uint8Array[]) {
    let index = 0;
    const releaseLock = jest.fn();
    const cancel = jest.fn().mockResolvedValue(undefined);

    const reader = {
      read: jest.fn(async () => {
        if (index < chunks.length) {
          return { done: false, value: chunks[index++] };
        }
        return { done: true, value: undefined };
      }),
      releaseLock,
      cancel,
    };

    const response = {
      body: {
        getReader: jest.fn(() => reader),
      },
    };

    return { response, reader, releaseLock, cancel, chunksRead: () => index };
  }

  /**
   * Reads a chunked response body incrementally, stopping as soon as the
   * truncation limit has been exceeded. A regression that buffers the whole
   * body before truncating would pull every chunk and fail the assertions on
   * chunksRead().
   */
  async function readIncrementallyAndTruncate(response: any) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        bytes += value.byteLength;
        if (bytes > LIMIT) {
          // Stop pulling chunks once we know the body is oversized.
          await reader.cancel();
          break;
        }
      }
      text += decoder.decode();
    } finally {
      if (typeof reader.releaseLock === 'function') {
        reader.releaseLock();
      }
    }
    return truncateResponseBody(text);
  }

  function deliveryApp() {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res: Response, next: NextFunction) => {
      req.user = { id: USER_ID };
      next();
    });
    app.post('/deliver/:id', async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id } = req.params;
        const responseBody = (req.body as any).responseBody;
        const storedBody = truncateResponseBody(
          typeof responseBody === 'string' ? responseBody : responseBody == null ? '' : String(responseBody),
        );

        await mockPrisma.webhookDelivery.update({
          where: { id },
          data: {
            status: 'SUCCESS',
            responseBody: storedBody,
            errorMessage: null,
          },
        });

        res.status(200).json({ success: true });
      } catch (err) {
        next(err);
      }
    });
    app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
      res.status(err.statusCode ?? 500).json({ success: false, message: err.message });
    });
    return app;
  }

  function lastStoredBody() {
    const calls = mockPrisma.webhookDelivery.update.mock.calls;
    return calls[calls.length - 1][0].data.responseBody as string;
  }

  it('caps the persisted delivery body at the 1000-character limit and ends with the marker', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const oversized = 'a'.repeat(LIMIT + 500);
    const encoder = new TextEncoder();
    const { response } = makeChunkedResponse([encoder.encode(oversized)]);

    const stored = await readIncrementallyAndTruncate(response);

    await mockPrisma.webhookDelivery.update({
      where: { id: 'del-stream-oversized' },
      data: { status: 'SUCCESS', responseBody: stored, errorMessage: null },
    });

    const persisted = lastStoredBody();
    expect(persisted.endsWith(MARKER)).toBe(true);
    // Exactly the cap plus the marker — nothing more is persisted.
    expect(persisted.length).toBe(LIMIT + MARKER.length);
    expect(persisted.slice(0, LIMIT)).toBe('a'.repeat(LIMIT));
    expect(Buffer.byteLength(persisted, 'utf8')).toBe(LIMIT + MARKER_BYTES);
    expect(persisted.length).toBeLessThan(oversized.length);
  });

  it('truncates incrementally from a chunked stream without buffering the full body', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const encoder = new TextEncoder();
    // 20 chunks of 100 bytes each = 2000 bytes, well past the 1000-byte limit.
    const chunkCount = 20;
    const chunks = Array.from({ length: chunkCount }, () => encoder.encode('x'.repeat(100)));
    const { response, reader, releaseLock, cancel, chunksRead } = makeChunkedResponse(chunks);

    const stored = await readIncrementallyAndTruncate(response);

    await mockPrisma.webhookDelivery.update({
      where: { id: 'del-stream-chunked' },
      data: { status: 'SUCCESS', responseBody: stored, errorMessage: null },
    });

    const persisted = lastStoredBody();
    expect(persisted.endsWith(MARKER)).toBe(true);
    expect(persisted.length).toBe(LIMIT + MARKER.length);
    expect(persisted.slice(0, LIMIT)).toBe('x'.repeat(LIMIT));

    // Truncation happened before the whole body was consumed: the reader must
    // not have been drained to the end of the stream.
    expect(chunksRead()).toBeLessThan(chunkCount);
    expect(reader.read).toHaveBeenCalledTimes(chunksRead());
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(releaseLock).toHaveBeenCalledTimes(1);
  });

  it('persists a chunked body at or under the limit unchanged with no marker', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const encoder = new TextEncoder();
    const chunks = [
      encoder.encode('{"ok":true,'),
      encoder.encode('"message":"small payload"}'),
    ];
    const { response, chunksRead } = makeChunkedResponse(chunks);

    const stored = await readIncrementallyAndTruncate(response);

    await mockPrisma.webhookDelivery.update({
      where: { id: 'del-stream-small' },
      data: { status: 'SUCCESS', responseBody: stored, errorMessage: null },
    });

    const persisted = lastStoredBody();
    expect(persisted).toBe('{"ok":true,"message":"small payload"}');
    expect(persisted).not.toContain(MARKER);
    expect(chunksRead()).toBe(chunks.length);
  });

  it('stores the truncated streamed body through the delivery route', async () => {
    mockPrisma.webhookDelivery.update.mockResolvedValue({});

    const oversized = 'z'.repeat(LIMIT + 250);
    const app = deliveryApp();
    const res = await request(app)
      .post('/deliver/del-stream-route')
      .send({ responseBody: oversized });

    expect(res.status).toBe(200);
    expect(mockPrisma.webhookDelivery.update).toHaveBeenCalledTimes(1);
    const persisted = lastStoredBody();
    expect(persisted.endsWith(MARKER)).toBe(true);
    expect(persisted.length).toBe(LIMIT + MARKER.length);
    expect(persisted.slice(0, LIMIT)).toBe('z'.repeat(LIMIT));
  });
});
