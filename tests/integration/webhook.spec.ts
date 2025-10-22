import crypto from 'crypto';
import express from 'express';
import request from 'supertest';
import { jest } from '@jest/globals';

process.env.WEBHOOK_SECRET = 'test_secret';
process.env.PAGARME_API_KEY = 'api_key';
process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/db';

const prismaMock = {
  webhookLog: {
    create: jest.fn().mockResolvedValue(null)
  },
  paymentIntent: {
    findFirst: jest.fn(),
    update: jest.fn().mockResolvedValue(null),
    create: jest.fn()
  },
  participant: {
    update: jest.fn().mockResolvedValue(null),
    findUnique: jest.fn()
  },
  rateio: {
    findUnique: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn()
  }
};

jest.unstable_mockModule('../../src/config/prisma.js', () => ({
  prisma: prismaMock,
  withPrismaShutdown: jest.fn()
}));

jest.unstable_mockModule('../../src/services/pagarme.service.js', () => ({
  PagarmeService: {
    createPixPaymentIntent: jest.fn(),
    recordAutomaticPayout: jest.fn().mockResolvedValue(undefined)
  }
}));

const { pagarmeWebhookHandler } = await import('../../src/webhooks/pagarme.js');

const app = express();
app.use(
  express.json({
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    }
  })
);
app.post('/webhooks/pagarme', (req, res, next) => pagarmeWebhookHandler(req, res, next));

const payload = {
  event_type: 'payment.paid',
  data: {
    id: 'pay_123',
    order: { id: 'order_123' },
    paid_amount: 5000,
    qr_code: 'qr',
    status: 'paid'
  }
};

function sign(body: any): string {
  const raw = JSON.stringify(body);
  const signature = crypto.createHmac('sha256', process.env.WEBHOOK_SECRET!).update(raw).digest('hex');
  return `sha256=${signature}`;
}

describe('Pagarme webhook', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.paymentIntent.findFirst.mockResolvedValue({
      id: 'intent_1',
      participant_id: 'part_1',
      copy_paste: 'copy'
    });
    prismaMock.participant.findUnique.mockResolvedValue({
      id: 'part_1',
      rateio_id: 'rateio_1',
      rateio: {
        id: 'rateio_1',
        total_amount_cents: 5000
      }
    });
    prismaMock.rateio.findUnique.mockResolvedValue({
      id: 'rateio_1',
      total_amount_cents: 5000,
      participants: [{ contributed_cents: 5000 }],
      status: 'ATIVO'
    });
  });

  it('processes paid event successfully', async () => {
    const response = await request(app)
      .post('/webhooks/pagarme')
      .set('x-hub-signature', sign(payload))
      .send(payload);

    expect(response.status).toBe(200);
    expect(prismaMock.paymentIntent.update).toHaveBeenCalled();
    expect(prismaMock.participant.update).toHaveBeenCalledWith({
      where: { id: 'part_1' },
      data: {
        contribution_status: 'PAID',
        contributed_cents: 5000
      }
    });
    expect(prismaMock.rateio.update).toHaveBeenCalled();
  });
});
