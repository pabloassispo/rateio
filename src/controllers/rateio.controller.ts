import type { Request, Response } from 'express';
import createError from 'http-errors';

import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';
import { pagarmeService } from '../services/pagarme.service.js';
import { RateioService } from '../services/rateio.service.js';
import { isValidPixKey } from '../utils/pix.js';

export class RateioController {
  static async createRateio(req: Request, res: Response): Promise<void> {
    const { title, total_amount_cents, deadline, privacy_mode, receivers, creator } = req.body;

    if (!Array.isArray(receivers) || receivers.length === 0) {
      throw createError(400, 'At least one receiver must be informed');
    }

    receivers.forEach((receiver: any) => {
      if (!receiver.name || !isValidPixKey(receiver.pix_key)) {
        throw createError(400, 'Receivers must include name and valid Pix key');
      }

      if (!receiver.percentage_or_amount_cents || receiver.percentage_or_amount_cents <= 0) {
        throw createError(400, 'Receivers must have a valid amount or percentage in cents');
      }
    });

    const parsedDeadline = deadline ? new Date(deadline) : new Date();

    if (Number.isNaN(parsedDeadline.getTime())) {
      throw createError(400, 'Invalid deadline');
    }

    const rateio = await RateioService.createRateio({
      title,
      total_amount_cents,
      deadline: parsedDeadline,
      privacy_mode,
      receivers
    });

    let initialIntent: { qr_code: string; copy_paste: string } | undefined;

    if (creator) {
      if (!creator.display_name) {
        throw createError(400, 'Creator display_name is required');
      }
      if (!isValidPixKey(creator.pix_key)) {
        throw createError(400, 'Invalid Pix key for creator');
      }

      const participant = await RateioService.addParticipant(rateio.id, {
        display_name: creator.display_name,
        pix_key: creator.pix_key,
        wants_refund: false
      });

      const intent = await PagarmeService.createPixPaymentIntent({
        rateio,
        participant,
        amount_cents: creator.amount_cents ?? total_amount_cents
      });

      initialIntent = { qr_code: intent.qr_code, copy_paste: intent.copy_paste };
    }

    res.status(201).json({
      id: rateio.id,
      share_url: `${env.appBaseUrl.replace(/\/$/, '')}/rateios/${rateio.id}`,
      rateio,
      payment_intent: initialIntent
    });
  }

  static async getRateio(req: Request, res: Response): Promise<void> {
    const { id } = req.params;
    const summary = await RateioService.getRateioSummary(id);
    res.json(summary);
  }

  static async addParticipant(req: Request, res: Response): Promise<void> {
    const { id } = req.params;
    const { display_name, pix_key, wants_refund } = req.body;

    if (!display_name) {
      throw createError(400, 'display_name is required');
    }

    if (!isValidPixKey(pix_key)) {
      throw createError(400, 'Invalid Pix key');
    }

    const participant = await RateioService.addParticipant(id, { display_name, pix_key, wants_refund });
    res.status(201).json(participant);
  }

  static async createPaymentIntent(req: Request, res: Response): Promise<void> {
    const { id, participantId } = req.params as { id: string; participantId: string };
    const { amount_cents } = req.body;

    if (!amount_cents || amount_cents <= 0) {
      throw createError(400, 'amount_cents must be greater than zero');
    }

    const [rateio, participant] = await Promise.all([
      prisma.rateio.findUnique({ where: { id } }),
      prisma.participant.findFirst({ where: { id: participantId, rateio_id: id } })
    ]);

    if (!rateio || !participant) {
      throw createError(404, 'Participant not found');
    }

    const intent = await PagarmeService.createPixPaymentIntent({ rateio, participant, amount_cents });
    res.status(201).json(intent);
  }

  static async cancelRateio(req: Request, res: Response): Promise<void> {
    const { id } = req.params;
    const rateio = await RateioService.cancelRateio(id);
    res.json(rateio);
  }
}
