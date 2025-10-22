import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { jest } from '@jest/globals';

process.env.WEBHOOK_SECRET = 'test_secret';
process.env.PAGARME_API_KEY = 'test_api_key';
process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/db';
process.env.APP_BASE_URL = 'http://localhost:3333';

type RateioStatus = 'ATIVO' | 'FECHADO' | 'DISPARADO_AUTOMATICO' | 'CANCELADO';

type RateioRecord = {
  id: string;
  title: string;
  total_amount_cents: number;
  deadline: Date;
  privacy_mode: string;
  status: RateioStatus;
  receivers: Array<{ name: string; pix_key: string; percentage_or_amount_cents: number }>;
};

type ParticipantRecord = {
  id: string;
  rateio_id: string;
  display_name: string;
  pix_key: string;
  wants_refund: boolean;
  participant_identifier: string;
  contribution_status: 'PENDING' | 'PAID';
  contributed_cents: number;
};

type PaymentIntentRecord = {
  id: string;
  participant_id: string;
  rateio_id: string;
  pagarme_payment_id: string;
  pagarme_order_id: string;
  expected_amount_cents: number;
  status: 'pending' | 'paid';
  qr_code: string;
  copy_paste: string;
};

const state = {
  rateios: new Map<string, RateioRecord>(),
  participants: new Map<string, ParticipantRecord>(),
  paymentIntents: new Map<string, PaymentIntentRecord>(),
  webhookLogs: [] as any[]
};

let rateioCounter = 0;
let participantCounter = 0;
let paymentIntentCounter = 0;

function resetState(): void {
  state.rateios.clear();
  state.participants.clear();
  state.paymentIntents.clear();
  state.webhookLogs = [];
  rateioCounter = 0;
  participantCounter = 0;
  paymentIntentCounter = 0;
}

const prismaMock = {
  rateio: {
    create: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn()
  },
  participant: {
    count: jest.fn(),
    create: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn()
  },
  paymentIntent: {
    create: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn()
  },
  webhookLog: {
    create: jest.fn()
  }
};

const recordAutomaticPayoutMock = jest.fn().mockResolvedValue(undefined);

const createPixPaymentIntentMock = jest.fn(async ({
  rateio,
  participant,
  amount_cents
}: {
  rateio: RateioRecord;
  participant: ParticipantRecord;
  amount_cents: number;
}) => {
  paymentIntentCounter += 1;
  const id = `intent_${paymentIntentCounter}`;
  const intent: PaymentIntentRecord = {
    id,
    participant_id: participant.id,
    rateio_id: rateio.id,
    pagarme_payment_id: `pay_${paymentIntentCounter}`,
    pagarme_order_id: `order_${paymentIntentCounter}`,
    expected_amount_cents: amount_cents,
    status: 'pending',
    qr_code: `qr_code_${paymentIntentCounter}`,
    copy_paste: `copy_paste_${paymentIntentCounter}`
  };
  state.paymentIntents.set(id, intent);
  return intent;
});

jest.unstable_mockModule('../../src/config/prisma.js', () => ({
  prisma: prismaMock,
  withPrismaShutdown: jest.fn()
}));

jest.unstable_mockModule('../../src/services/pagarme.service.js', () => ({
  PagarmeService: {
    createPixPaymentIntent: createPixPaymentIntentMock,
    recordAutomaticPayout: recordAutomaticPayoutMock
  }
}));

const { RateioController } = await import('../../src/controllers/rateio.controller.js');
const { WebhookProcessorService } = await import('../../src/services/webhook.service.js');

function setupPrismaMocks(): void {
  prismaMock.rateio.create.mockImplementation(async ({ data }: { data: any }) => {
    rateioCounter += 1;
    const id = `rateio_${rateioCounter}`;
    const record: RateioRecord = {
      id,
      title: data.title,
      total_amount_cents: data.total_amount_cents,
      deadline: data.deadline,
      privacy_mode: data.privacy_mode ?? 'TOTAL',
      status: 'ATIVO',
      receivers: (data.receivers?.create ?? []).map((receiver: any) => ({
        name: receiver.name,
        pix_key: receiver.pix_key,
        percentage_or_amount_cents: receiver.percentage_or_amount_cents
      }))
    };
    state.rateios.set(id, record);
    return { ...record };
  });

  prismaMock.rateio.findUnique.mockImplementation(async ({ where, include }: { where: any; include?: any }) => {
    const record = state.rateios.get(where.id);
    if (!record) {
      return null;
    }
    const result: any = { ...record };
    if (include?.participants) {
      result.participants = Array.from(state.participants.values()).filter(
        (participant) => participant.rateio_id === record.id
      );
    }
    if (include?.receivers) {
      result.receivers = record.receivers;
    }
    return result;
  });

  prismaMock.rateio.update.mockImplementation(async ({ where, data }: { where: any; data: any }) => {
    const record = state.rateios.get(where.id);
    if (!record) {
      throw new Error('Rateio not found');
    }
    const updated: RateioRecord = {
      ...record,
      ...data,
      status: (data.status as RateioStatus | undefined) ?? record.status,
      receivers: record.receivers
    };
    state.rateios.set(where.id, updated);
    return { ...updated };
  });

  prismaMock.rateio.findMany.mockImplementation(async ({ include }: { include?: any } = {}) => {
    return Array.from(state.rateios.values()).map((record) => {
      const result: any = { ...record };
      if (include?.participants) {
        result.participants = Array.from(state.participants.values()).filter(
          (participant) => participant.rateio_id === record.id
        );
      }
      return result;
    });
  });

  prismaMock.participant.count.mockImplementation(async ({ where }: { where: any }) => {
    return Array.from(state.participants.values()).filter(
      (participant) => participant.rateio_id === where.rateio_id
    ).length;
  });

  prismaMock.participant.create.mockImplementation(async ({ data }: { data: any }) => {
    participantCounter += 1;
    const id = `participant_${participantCounter}`;
    const record: ParticipantRecord = {
      id,
      rateio_id: data.rateio_id,
      display_name: data.display_name,
      pix_key: data.pix_key,
      wants_refund: data.wants_refund ?? false,
      participant_identifier: data.participant_identifier,
      contribution_status: data.contribution_status ?? 'PENDING',
      contributed_cents: data.contributed_cents ?? 0
    };
    state.participants.set(id, record);
    return { ...record };
  });

  prismaMock.participant.findFirst.mockImplementation(async ({ where }: { where: any }) => {
    return (
      Array.from(state.participants.values()).find((participant) => {
        if (where.id && participant.id !== where.id) {
          return false;
        }
        if (where.rateio_id && participant.rateio_id !== where.rateio_id) {
          return false;
        }
        return true;
      }) ?? null
    );
  });

  prismaMock.participant.findUnique.mockImplementation(async ({ where, include }: { where: any; include?: any }) => {
    const participant = state.participants.get(where.id);
    if (!participant) {
      return null;
    }
    const result: any = { ...participant };
    if (include?.rateio) {
      const rateio = state.rateios.get(participant.rateio_id);
      if (rateio) {
        result.rateio = { ...rateio };
      }
    }
    return result;
  });

  prismaMock.participant.update.mockImplementation(async ({ where, data }: { where: any; data: any }) => {
    const participant = state.participants.get(where.id);
    if (!participant) {
      throw new Error('Participant not found');
    }
    const updated: ParticipantRecord = {
      ...participant,
      ...data,
      contribution_status: data.contribution_status ?? participant.contribution_status,
      contributed_cents: data.contributed_cents ?? participant.contributed_cents
    };
    state.participants.set(where.id, updated);
    return { ...updated };
  });

  prismaMock.paymentIntent.create.mockImplementation(async ({ data }: { data: any }) => {
    paymentIntentCounter += 1;
    const id = `intent_${paymentIntentCounter}`;
    const record: PaymentIntentRecord = {
      id,
      participant_id: data.participant_id,
      rateio_id: data.rateio_id,
      pagarme_payment_id: data.pagarme_payment_id,
      pagarme_order_id: data.pagarme_order_id,
      expected_amount_cents: data.expected_amount_cents,
      status: (data.status as 'pending' | 'paid') ?? 'pending',
      qr_code: data.qr_code,
      copy_paste: data.copy_paste
    };
    state.paymentIntents.set(id, record);
    return { ...record };
  });

  prismaMock.paymentIntent.findFirst.mockImplementation(async ({ where }: { where: any }) => {
    return (
      Array.from(state.paymentIntents.values()).find((intent) => {
        if (where.pagarme_payment_id && intent.pagarme_payment_id === where.pagarme_payment_id) {
          return true;
        }
        if (where.pagarme_order_id && intent.pagarme_order_id === where.pagarme_order_id) {
          return true;
        }
        return false;
      }) ?? null
    );
  });

  prismaMock.paymentIntent.update.mockImplementation(async ({ where, data }: { where: any; data: any }) => {
    const intent = state.paymentIntents.get(where.id);
    if (!intent) {
      throw new Error('PaymentIntent not found');
    }
    const updated: PaymentIntentRecord = {
      ...intent,
      ...data,
      status: (data.status as 'pending' | 'paid' | undefined) ?? intent.status,
      copy_paste: data.copy_paste ?? intent.copy_paste,
      qr_code: data.qr_code ?? intent.qr_code
    };
    state.paymentIntents.set(where.id, updated);
    return { ...updated };
  });

  prismaMock.webhookLog.create.mockImplementation(async ({ data }: { data: any }) => {
    state.webhookLogs.push(data);
    return data;
  });
}

setupPrismaMocks();

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<void> | void) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function buildApp(): express.Express {
  const app = express();
  app.use(express.json());

  app.post('/api/rateios', asyncHandler((req, res) => RateioController.createRateio(req, res)));
  app.post('/api/rateios/:id/participants', asyncHandler((req, res) => RateioController.addParticipant(req, res)));
  app.post(
    '/api/rateios/:id/participants/:participantId/intent',
    asyncHandler((req, res) => RateioController.createPaymentIntent(req, res))
  );
  app.post(
    '/api/webhooks/pagarme',
    asyncHandler(async (req, res) => {
      await WebhookProcessorService.handlePaymentEvent(req.body);
      res.status(200).json({ message: 'ok' });
    })
  );

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    res.status(err.status ?? 500).json({ message: err.message ?? 'Internal Server Error' });
  });

  return app;
}

describe('Payment flow integration', () => {
  let app: express.Express;

  beforeEach(() => {
    jest.clearAllMocks();
    resetState();
    app = buildApp();
  });

  it('creates rateio, participant, payment intent and processes paid webhook to trigger payouts', async () => {
    const createResponse = await request(app)
      .post('/api/rateios')
      .send({
        title: 'Viagem em família',
        total_amount_cents: 5000,
        deadline: new Date().toISOString(),
        privacy_mode: 'TOTAL',
        receivers: [
          {
            name: 'Ana',
            pix_key: 'ana@example.com',
            percentage_or_amount_cents: 5000
          }
        ]
      })
      .expect(201);

    const rateioId: string = createResponse.body.id;
    expect(rateioId).toBeDefined();

    const participantResponse = await request(app)
      .post(`/api/rateios/${rateioId}/participants`)
      .send({
        display_name: 'Carlos',
        pix_key: 'carlos@example.com'
      })
      .expect(201);

    const participantId: string = participantResponse.body.id;
    expect(participantId).toBeDefined();

    const intentResponse = await request(app)
      .post(`/api/rateios/${rateioId}/participants/${participantId}/intent`)
      .send({ amount_cents: 5000 })
      .expect(201);

    expect(intentResponse.body.qr_code).toContain('qr_code_');
    const pagarmePaymentId: string = intentResponse.body.pagarme_payment_id;
    const pagarmeOrderId: string = intentResponse.body.pagarme_order_id;

    const webhookPayload = {
      event_type: 'payment.paid',
      data: {
        id: pagarmePaymentId,
        order: { id: pagarmeOrderId },
        paid_amount: 5000,
        qr_code: 'qr_code_final'
      }
    };

    await request(app).post('/api/webhooks/pagarme').send(webhookPayload).expect(200);

    const participant = state.participants.get(participantId);
    expect(participant?.contribution_status).toBe('PAID');
    expect(participant?.contributed_cents).toBe(5000);

    const rateio = state.rateios.get(rateioId);
    expect(rateio?.status).toBe('DISPARADO_AUTOMATICO');

    expect(recordAutomaticPayoutMock).toHaveBeenCalledWith(rateioId);

    const updateCalls = prismaMock.rateio.update.mock.calls.map((call) => call[0]);
    expect(updateCalls).toEqual([
      { where: { id: rateioId }, data: { status: 'FECHADO' } },
      { where: { id: rateioId }, data: { status: 'DISPARADO_AUTOMATICO' } }
    ]);
  });
});
