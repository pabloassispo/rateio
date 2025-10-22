// Referência: https://docs.pagar.me/reference
import axios, { AxiosError, type AxiosInstance } from 'axios';
import crypto from 'node:crypto';

import { env } from '../config/env.js';

interface CreatePixOrderPayload {
  amount_cents: number;
  reference_id: string;
  description: string;
}

interface PagarmeOrderResponse {
  id: string;
  charges: Array<{
    id: string;
    last_transaction: {
      id: string;
      qr_code: string;
      pix_copia_e_cola: string;
    };
  }>;
}

interface PagarmePaymentResponse {
  id: string;
  status: string;
  amount: number;
  [key: string]: unknown;
}

interface PagarmeRefundResponse {
  id: string;
  status: string;
  [key: string]: unknown;
}

interface CreatePixOrderResult {
  order_id: string;
  payment_id: string;
  qr_code: string;
  copy_paste: string;
}

const pagarmeClient: AxiosInstance = axios.create({
  baseURL: env.pagarmeBaseUrl,
  timeout: 10000,
  headers: {
    Authorization: `Basic ${Buffer.from(`${env.pagarmeApiKey}:`).toString('base64')}`,
    'Content-Type': 'application/json'
  }
});

function assertApiKey(): void {
  if (!env.pagarmeApiKey) {
    throw new Error('PAGARME_API_KEY não configurada.');
  }

  pagarmeClient.defaults.headers.common['Authorization'] = `Basic ${Buffer.from(`${env.pagarmeApiKey}:`).toString('base64')}`;
}

async function requestWithRetry<T>(fn: () => Promise<T>, retries = 3, baseDelayMs = 500): Promise<T> {
  let attempt = 0;
  let lastError: unknown;

  while (attempt <= retries) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt === retries) {
        break;
      }
      const delay = baseDelayMs * 2 ** attempt;
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw formatAxiosError(lastError);
}

function formatAxiosError(error: unknown): Error {
  if (axios.isAxiosError(error)) {
    const axiosError = error as AxiosError<{ message?: string; errors?: unknown }>;
    const responseData = axiosError.response?.data;
    const details = responseData && typeof responseData === 'object' ? JSON.stringify(responseData) : undefined;
    const message =
      axiosError.response?.data?.message ??
      axiosError.message ??
      'Erro desconhecido ao comunicar com Pagar.me';

    return new Error(details ? `${message} - detalhes: ${details}` : message);
  }

  return error instanceof Error ? error : new Error('Erro desconhecido ao comunicar com Pagar.me');
}

export async function createPixOrder({
  amount_cents,
  reference_id,
  description
}: CreatePixOrderPayload): Promise<CreatePixOrderResult> {
  assertApiKey();

  if (amount_cents <= 0) {
    throw new Error('amount_cents deve ser maior que zero.');
  }

  try {
    const response = await requestWithRetry(() =>
      pagarmeClient.post<PagarmeOrderResponse>('/orders', {
        reference_id,
        items: [
          {
            amount: amount_cents,
            description,
            quantity: 1,
            code: reference_id
          }
        ],
        payments: [
          {
            payment_method: 'pix',
            pix: {
              expires_in: 3600
            }
          }
        ],
        customer: {
          name: description
        },
        metadata: {
          reference_id
        }
      })
    );

    const order = response.data;
    const charge = order.charges?.[0];
    const transaction = charge?.last_transaction;

    if (!order.id || !transaction?.id || !transaction.qr_code || !transaction.pix_copia_e_cola) {
      throw new Error('Resposta inesperada da API do Pagar.me ao criar pedido PIX');
    }

    return {
      order_id: order.id,
      payment_id: transaction.id,
      qr_code: transaction.qr_code,
      copy_paste: transaction.pix_copia_e_cola
    };
  } catch (error) {
    throw formatAxiosError(error);
  }
}

export async function getPayment(payment_id: string): Promise<PagarmePaymentResponse> {
  assertApiKey();

  try {
    const response = await requestWithRetry(() => pagarmeClient.get<PagarmePaymentResponse>(`/payments/${payment_id}`));
    return response.data;
  } catch (error) {
    throw formatAxiosError(error);
  }
}

export async function refundPayment(payment_id: string): Promise<PagarmeRefundResponse> {
  assertApiKey();

  try {
    const response = await requestWithRetry(() =>
      pagarmeClient.post<PagarmeRefundResponse>(`/payments/${payment_id}/refunds`, {})
    );
    return response.data;
  } catch (error) {
    throw formatAxiosError(error);
  }
}

export function verifyWebhookSignature(req_raw_body: Buffer | string, signature_header?: string | null): boolean {
  if (!signature_header || !env.pagarmeApiKey) {
    return false;
  }

  const normalizedSignature = signature_header.replace(/^sha256=/i, '').trim();
  if (!normalizedSignature) {
    return false;
  }

  const payload = Buffer.isBuffer(req_raw_body) ? req_raw_body : Buffer.from(req_raw_body, 'utf8');
  const computed = crypto.createHmac('sha256', env.pagarmeApiKey).update(payload).digest('hex');
  const computedBuffer = Buffer.from(computed, 'hex');

  let receivedBuffer: Buffer;
  try {
    receivedBuffer = Buffer.from(normalizedSignature, 'hex');
  } catch {
    return false;
  }

  if (computedBuffer.length !== receivedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(computedBuffer, receivedBuffer);
}
