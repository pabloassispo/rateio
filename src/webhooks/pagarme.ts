codex/add-pagar.me-webhook-integration
import crypto from 'crypto';
import express, { Request, Response } from 'express';

export const pagarmeWebhookRouter = express.Router();

const WEBHOOK_SECRET =
  process.env.WEBHOOK_SECRET ?? process.env.PAGARME_WEBHOOK_SECRET ?? process.env.PAGARME_WEBHOOK_SIGNATURE ?? '';

export interface PaymentIntent {
  id: string;
  pagarmePaymentId?: string | null;
  pagarmeOrderId?: string | null;
  participantId: string;
  rateioId: string;
  expectedAmountCents: number;
}

export interface Participant {
  id: string;
  contributionStatus: 'PENDING' | 'PAID' | string;
  contributedCents: number;
}

export interface Rateio {
  id: string;
  totalAmountCents: number;
  status: string;
}

export interface WebhookLogEntry {
  provider: 'pagarme';
  eventType?: string;
  rawPayload: string;
  status: 'SUCCESS' | 'FAILED';
  message?: string;
}

export interface PagarmeWebhookRepositories {
  paymentIntents: {
    findByPagarmePaymentId(paymentId: string): Promise<PaymentIntent | null>;
    findByOrderId(orderId: string): Promise<PaymentIntent | null>;
    save(paymentIntent: PaymentIntent): Promise<void>;
  };
  participants: {
    markAsPaid(participantId: string, contributedCents: number): Promise<Participant>;
    sumContributions(rateioId: string): Promise<number>;
  };
  rateios: {
    findById(rateioId: string): Promise<Rateio | null>;
    markAsDispatchedAutomatic(rateioId: string): Promise<Rateio>;
  };
  transfers: {
    triggerAutomaticSplit(rateio: Rateio, paymentIntent: PaymentIntent): Promise<void>;
  };
  webhookLogs: {
    create(entry: WebhookLogEntry): Promise<void>;
  };
}

let repositories: PagarmeWebhookRepositories = {
  paymentIntents: {
    async findByPagarmePaymentId() {
      throw new Error('Implement paymentIntents.findByPagarmePaymentId');
    },
    async findByOrderId() {
      throw new Error('Implement paymentIntents.findByOrderId');
    },
    async save() {
      throw new Error('Implement paymentIntents.save');
    },
  },
  participants: {
    async markAsPaid() {
      throw new Error('Implement participants.markAsPaid');
    },
    async sumContributions() {
      throw new Error('Implement participants.sumContributions');
    },
  },
  rateios: {
    async findById() {
      throw new Error('Implement rateios.findById');
    },
    async markAsDispatchedAutomatic() {
      throw new Error('Implement rateios.markAsDispatchedAutomatic');
    },
  },
  transfers: {
    async triggerAutomaticSplit() {
      throw new Error('Implement transfers.triggerAutomaticSplit');
    },
  },
  webhookLogs: {
    async create() {
      throw new Error('Implement webhookLogs.create');
    },
  },
};

export function setPagarmeWebhookRepositories(customRepositories: PagarmeWebhookRepositories): void {
  repositories = customRepositories;
}

function timingSafeCompare(a: string, b: string): boolean {
  const normalizedA = a.trim();
  const normalizedB = b.trim();
  if (!normalizedA || !normalizedB) {
    return false;
  }

  const bufferA = Buffer.from(normalizedA);
  const bufferB = Buffer.from(normalizedB);
  if (bufferA.length !== bufferB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufferA, bufferB);
}

function buildExpectedSignatures(rawBody: Buffer): { prefixed: string; plain: string } {
  const digest = crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex');
  return {
    prefixed: `sha256=${digest}`,
    plain: digest,
  };
}

function normalizeSignatureHeader(signatureHeader: string | undefined | null): string {
  if (!signatureHeader) {
    return '';
  }
  const trimmed = signatureHeader.trim();
  return trimmed.startsWith('sha256=') ? trimmed : `sha256=${trimmed}`;
}

function validateSignature(req: Request, rawBody: Buffer): boolean {
  if (!WEBHOOK_SECRET) {
    return false;
  }

  const headerSignature = normalizeSignatureHeader(req.header('X-PagarMe-Signature') ?? req.header('x-pagarme-signature'));
  const { prefixed, plain } = buildExpectedSignatures(rawBody);

  if (headerSignature) {
    return timingSafeCompare(headerSignature, prefixed) || timingSafeCompare(headerSignature, plain);
  }

  return timingSafeCompare(WEBHOOK_SECRET, plain) || timingSafeCompare(WEBHOOK_SECRET, prefixed);
}

async function logWebhook(entry: WebhookLogEntry): Promise<void> {
  try {
    await repositories.webhookLogs.create(entry);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[pagarme:webhook] failed to persist webhook log', error);
  }
}

async function handlePaymentPaid(payload: any) {
  const paymentId: string | undefined = payload?.data?.id ?? payload?.data?.payment?.id ?? payload?.data?.object?.id;
  const orderId: string | undefined = payload?.data?.order_id ?? payload?.data?.order?.id;
  const paidAmountCents: number = Number(
    payload?.data?.amount ?? payload?.data?.paid_amount ?? payload?.data?.payment?.amount ?? payload?.data?.object?.amount ?? 0
  );

  let paymentIntent: PaymentIntent | null = null;
  if (paymentId) {
    paymentIntent = await repositories.paymentIntents.findByPagarmePaymentId(paymentId);
  }
  if (!paymentIntent && orderId) {
    paymentIntent = await repositories.paymentIntents.findByOrderId(orderId);
  }

  if (!paymentIntent) {
    throw new Error(`PaymentIntent not found for paymentId=${paymentId ?? 'n/a'} orderId=${orderId ?? 'n/a'}`);
  }

  const participant = await repositories.participants.markAsPaid(
    paymentIntent.participantId,
    paidAmountCents || paymentIntent.expectedAmountCents
  );
  const totalContributedCents = await repositories.participants.sumContributions(paymentIntent.rateioId);

  const rateio = await repositories.rateios.findById(paymentIntent.rateioId);
  if (!rateio) {
    throw new Error(`Rateio not found for id=${paymentIntent.rateioId}`);
  }

  const progress = rateio.totalAmountCents === 0 ? 0 : totalContributedCents / rateio.totalAmountCents;

  if (progress >= 1) {
    const updatedRateio = await repositories.rateios.markAsDispatchedAutomatic(rateio.id);
    await repositories.transfers.triggerAutomaticSplit(updatedRateio, paymentIntent);
    return {
      participant,
      totalContributedCents,
      rateio: updatedRateio,
      progress,
    };
  }

  return {
    participant,
    totalContributedCents,
    rateio,
    progress,
  };
}

function parseEventType(payload: any): string | undefined {
  return payload?.event ?? payload?.type ?? payload?.data?.type ?? payload?.event_type;
}

pagarmeWebhookRouter.post(
  '/webhooks/pagarme',
  express.raw({ type: 'application/json' }),
  async (req: Request, res: Response): Promise<void> => {
    const rawBody = req.body as Buffer;
    const payloadAsString = rawBody.toString('utf8');

    const isValidSignature = validateSignature(req, rawBody);

    if (!isValidSignature) {
      await logWebhook({
        provider: 'pagarme',
        rawPayload: payloadAsString,
        status: 'FAILED',
        message: 'Invalid signature',
      });
      res.status(400).send('invalid signature');
      return;
    }

    let payload: any;
    try {
      payload = JSON.parse(payloadAsString || '{}');
    } catch (error) {
      await logWebhook({
        provider: 'pagarme',
        rawPayload: payloadAsString,
        status: 'FAILED',
        message: 'Invalid JSON payload',
      });
      res.status(200).send('ok');
      return;
    }

    const eventType = parseEventType(payload);

    try {
      switch (eventType) {
        case 'payment.paid': {
          const result = await handlePaymentPaid(payload);
          await logWebhook({
            provider: 'pagarme',
            rawPayload: payloadAsString,
            status: 'SUCCESS',
            eventType,
            message: `Participant ${result.participant.id} marked as paid. Progress: ${(result.progress * 100).toFixed(2)}%`,
          });
          break;
        }
        case 'order.paid':
        case 'payment.refunded':
        default: {
          await logWebhook({
            provider: 'pagarme',
            rawPayload: payloadAsString,
            status: 'SUCCESS',
            eventType,
            message: `Unhandled event ${eventType ?? 'unknown'}`,
          });
        }
      }
    } catch (error: any) {
      await logWebhook({
        provider: 'pagarme',
        rawPayload: payloadAsString,
        status: 'FAILED',
        eventType,
        message: error?.message ?? 'Unexpected error',
      });
    }

    res.status(200).send('ok');
  }
);

export default pagarmeWebhookRouter;

// Pagar.me webhook payload references:
// - payment.paid: https://docs.pagar.me/docs/webhooks#section-exemplo-de-payload-de-payment-paid
// - order.paid: https://docs.pagar.me/docs/webhooks#section-exemplo-de-payload-de-order-paid
// - payment.refunded: https://docs.pagar.me/docs/webhooks#section-exemplo-de-payload-de-payment-refunded

// Para realizar o split automático dos recebíveis via Pagar.me consulte:
// https://docs.pagar.me/docs/split-de-pagamentos
