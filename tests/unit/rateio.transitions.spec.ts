import { jest } from '@jest/globals';

const prismaMock = {
  rateio: {
    findUnique: jest.fn(),
    update: jest.fn()
  },
  participant: {
    update: jest.fn(),
    findUnique: jest.fn()
  },
  paymentIntent: {
    findFirst: jest.fn(),
    update: jest.fn()
  },
  webhookLog: {
    create: jest.fn()
  }
};

const recordAutomaticPayoutMock = jest.fn();

jest.unstable_mockModule('../../src/config/prisma.js', () => ({
  prisma: prismaMock,
  withPrismaShutdown: jest.fn()
}));

jest.unstable_mockModule('../../src/services/pagarme.service.js', () => ({
  PagarmeService: {
    recordAutomaticPayout: recordAutomaticPayoutMock
  }
}));

const { RateioService } = await import('../../src/services/rateio.service.js');
const { WebhookProcessorService } = await import('../../src/services/webhook.service.js');

interface StoredRateio {
  id: string;
  status: 'ATIVO' | 'FECHADO' | 'DISPARADO_AUTOMATICO';
  total_amount_cents: number;
}

interface StoredParticipant {
  id: string;
  rateio_id: string;
  contribution_status: 'PENDING' | 'PAID';
  contributed_cents: number;
}

interface StoredPaymentIntent {
  id: string;
  participant_id: string;
  pagarme_payment_id: string;
  pagarme_order_id: string;
  status: 'pending' | 'paid';
}

let storedRateio: StoredRateio;
let storedParticipant: StoredParticipant;
let storedIntent: StoredPaymentIntent;

function resetState(): void {
  storedRateio = {
    id: 'rateio_1',
    status: 'ATIVO',
    total_amount_cents: 5000
  };

  storedParticipant = {
    id: 'participant_1',
    rateio_id: 'rateio_1',
    contribution_status: 'PENDING',
    contributed_cents: 0
  };

  storedIntent = {
    id: 'intent_1',
    participant_id: 'participant_1',
    pagarme_payment_id: 'pay_123',
    pagarme_order_id: 'order_123',
    status: 'pending'
  };
}

function setupMocks(): void {
  prismaMock.rateio.findUnique.mockImplementation(async ({ include }: { include?: any }) => {
    if (!storedRateio) {
      return null;
    }

    if (include?.participants) {
      return {
        ...storedRateio,
        participants: [
          {
            ...storedParticipant
          }
        ]
      };
    }

    return { ...storedRateio };
  });

  prismaMock.rateio.update.mockImplementation(async ({ data }: { data: Partial<StoredRateio> }) => {
    storedRateio = { ...storedRateio, ...data };
    return { ...storedRateio };
  });

  prismaMock.participant.update.mockImplementation(async ({ data }: { data: Partial<StoredParticipant> }) => {
    storedParticipant = { ...storedParticipant, ...data };
    return { ...storedParticipant };
  });

  prismaMock.participant.findUnique.mockImplementation(async () => ({
    ...storedParticipant,
    rateio: { ...storedRateio }
  }));

  prismaMock.paymentIntent.findFirst.mockImplementation(async ({ where }: { where: any }) => {
    if (where?.pagarme_payment_id === storedIntent.pagarme_payment_id) {
      return { ...storedIntent };
    }
    if (where?.pagarme_order_id === storedIntent.pagarme_order_id) {
      return { ...storedIntent };
    }
    return null;
  });

  prismaMock.paymentIntent.update.mockImplementation(async ({ data }: { data: Partial<StoredPaymentIntent> }) => {
    storedIntent = { ...storedIntent, ...data };
    return { ...storedIntent };
  });
}

resetState();
setupMocks();

describe('Rateio status transitions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetState();
    setupMocks();
  });

  it('promotes ATIVO rateio to FECHADO when reaching 100% progress', async () => {
    storedParticipant.contributed_cents = 5000;

    await RateioService.updateRateioProgress('rateio_1');

    expect(prismaMock.rateio.update).toHaveBeenCalledWith({
      where: { id: 'rateio_1' },
      data: { status: 'FECHADO' }
    });
    expect(storedRateio.status).toBe('FECHADO');
  });

  it('marks rateio as DISPARADO_AUTOMATICO and triggers payout after webhook', async () => {
    const payload = {
      event_type: 'payment.paid',
      data: {
        id: storedIntent.pagarme_payment_id,
        order: { id: storedIntent.pagarme_order_id },
        paid_amount: storedRateio.total_amount_cents,
        qr_code: 'qr_code'
      }
    };

    await WebhookProcessorService.handlePaymentEvent(payload);

    expect(prismaMock.rateio.update).toHaveBeenCalledWith({
      where: { id: 'rateio_1' },
      data: { status: 'FECHADO' }
    });
    expect(prismaMock.rateio.update).toHaveBeenCalledWith({
      where: { id: 'rateio_1' },
      data: { status: 'DISPARADO_AUTOMATICO' }
    });
    expect(recordAutomaticPayoutMock).toHaveBeenCalledWith('rateio_1');
    expect(storedRateio.status).toBe('DISPARADO_AUTOMATICO');
  });
});
