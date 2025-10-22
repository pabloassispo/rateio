import type { Participant, PaymentIntent } from '@prisma/client';
import createError from 'http-errors';

import { prisma } from '../config/prisma.js';
import { RateioService, calculateProgress } from './rateio.service.js';
import { PagarmeService } from './pagarme.service.js';

interface WebhookPayload {
  id?: string;
  event_type: string;
  data?: any;
}

export class WebhookProcessorService {
  static async logWebhook(payload: WebhookPayload, success: boolean, processedAt?: Date): Promise<void> {
    await prisma.webhookLog.create({
      data: {
        raw_payload: payload as any,
        event_type: payload.event_type,
        success,
        processed_at: processedAt
      }
    });
  }

  static async handlePaymentEvent(payload: WebhookPayload): Promise<void> {
    const eventType = payload.event_type;

    if (!payload.data) {
      throw createError(400, 'Webhook payload missing data');
    }

    if (eventType === 'payment.paid' || eventType === 'order.paid') {
      const amount = Number(payload.data.paid_amount ?? payload.data.amount ?? 0);
      const paymentId: string | undefined = payload.data.id ?? payload.data.payment?.id;
      const orderId: string | undefined = payload.data.order?.id ?? payload.data.order_id;

      if (!paymentId && !orderId) {
        throw createError(400, 'Unable to resolve payment intent reference');
      }

      const intent = await this.findPaymentIntent({ paymentId, orderId });

      if (!intent) {
        throw createError(404, 'Payment intent not found');
      }

      await prisma.paymentIntent.update({
        where: { id: intent.id },
        data: {
          status: 'paid',
          copy_paste: payload.data.qr_code ?? intent.copy_paste
        }
      });

      await prisma.participant.update({
        where: { id: intent.participant_id },
        data: {
          contribution_status: 'PAID',
          contributed_cents: amount
        }
      });

      const participant = await prisma.participant.findUnique({
        where: { id: intent.participant_id },
        include: { rateio: true }
      });

      if (!participant || !participant.rateio) {
        throw createError(404, 'Participant not found after update');
      }

      await RateioService.updateRateioProgress(participant.rateio_id);

      const rateio = await prisma.rateio.findUnique({
        where: { id: participant.rateio_id },
        include: { participants: true }
      });

      if (rateio) {
        const { progress_percentage } = calculateProgress(
          rateio.participants as Participant[],
          rateio.total_amount_cents
        );

        if (progress_percentage >= 100) {
          if (rateio.status === 'FECHADO') {
            await prisma.rateio.update({
              where: { id: rateio.id },
              data: { status: 'DISPARADO_AUTOMATICO' }
            });
            await PagarmeService.recordAutomaticPayout(rateio.id);
          } else if (rateio.status === 'DISPARADO_AUTOMATICO') {
            await PagarmeService.recordAutomaticPayout(rateio.id);
          }
        }
      }
    }
  }

  private static async findPaymentIntent({
    paymentId,
    orderId
  }: {
    paymentId?: string;
    orderId?: string;
  }): Promise<PaymentIntent | null> {
    if (paymentId) {
      const intent = await prisma.paymentIntent.findFirst({
        where: { pagarme_payment_id: paymentId }
      });
      if (intent) return intent;
    }

    if (orderId) {
      return prisma.paymentIntent.findFirst({
        where: { pagarme_order_id: orderId }
      });
    }

    return null;
  }
}
