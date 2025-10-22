import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';

import { env } from '../config/env.js';
import { WebhookProcessorService } from '../services/webhook.service.js';

function verifySignature(req: Request): boolean {
  const signatureHeader = req.headers['x-hub-signature'] ?? req.headers['x-pagarme-signature'];
  if (!signatureHeader || typeof signatureHeader !== 'string') {
    return false;
  }

  const expectedSignature = crypto
    .createHmac('sha256', env.webhookSecret)
    .update((req as any).rawBody ?? '')
    .digest('hex');

  const [, signature] = signatureHeader.split('=');
  const provided = Buffer.from(signature ?? '', 'hex');
  const expected = Buffer.from(expectedSignature, 'hex');

  if (provided.length !== expected.length) {
    return false;
  }

  return crypto.timingSafeEqual(provided, expected);
}

export async function pagarmeWebhookHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!verifySignature(req)) {
      await WebhookProcessorService.logWebhook(req.body, false);
      res.status(401).json({ message: 'Invalid signature' });
      return;
    }

    const payload = req.body;

    await WebhookProcessorService.handlePaymentEvent(payload);
    await WebhookProcessorService.logWebhook(payload, true, new Date());

    res.status(200).json({ received: true });
  } catch (error) {
    await WebhookProcessorService.logWebhook(req.body, false);
    next(error);
  }
}
