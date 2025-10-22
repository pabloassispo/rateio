import axios from 'axios';
import type { Participant, Rateio } from '@prisma/client';

import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';

interface PixPaymentIntent {
  rateio: Rateio;
  participant: Participant;
  amount_cents: number;
}

interface PagarmeOrderResponse {
  id: string;
  charges: Array<{
    id: string;
    last_transaction: {
      id: string;
      qr_code: string;
      qr_code_url?: string;
      qr_code_expiration_date?: string;
      pix_copia_e_cola: string;
      status: string;
    };
  }>;
}

export class PagarmeService {
  static client = axios.create({
    baseURL: env.pagarmeBaseUrl,
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.pagarmeApiKey}:`).toString('base64')}`,
      'Content-Type': 'application/json'
    },
    timeout: 10000
  });

  static async createPixPaymentIntent({
    rateio,
    participant,
    amount_cents
  }: PixPaymentIntent): Promise<{ qr_code: string; copy_paste: string; order_id: string; payment_id: string }>
  {
    const response = await this.client.post<PagarmeOrderResponse>('/orders', {
      items: [
        {
          amount: amount_cents,
          description: `Contribuição ${rateio.title} - ${participant.participant_identifier}`,
          quantity: 1
        }
      ],
      customer: {
        name: participant.display_name
      },
      payments: [
        {
          payment_method: 'pix',
          pix: {
            expires_in: 3600
          }
        }
      ]
    });

    const order = response.data;
    const charge = order.charges[0];
    const transaction = charge.last_transaction;

    await prisma.paymentIntent.create({
      data: {
        participant_id: participant.id,
        pagarme_order_id: order.id,
        pagarme_payment_id: transaction.id,
        qr_code: transaction.qr_code,
        copy_paste: transaction.pix_copia_e_cola,
        status: transaction.status
      }
    });

    return {
      qr_code: transaction.qr_code,
      copy_paste: transaction.pix_copia_e_cola,
      order_id: order.id,
      payment_id: transaction.id
    };
  }

  static async recordAutomaticPayout(rateioId: string): Promise<void> {
    await prisma.rateio.update({
      where: { id: rateioId },
      data: {
        status: 'DISPARADO_AUTOMATICO'
      }
    });
  }
}
