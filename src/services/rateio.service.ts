import createError from 'http-errors';

import { prisma } from '../config/prisma.js';
import type {
  ContributionStatus,
  Participant,
  PrivacyMode,
  Rateio,
  RateioStatus
} from '@prisma/client';

interface RateioInput {
  title: string;
  total_amount_cents: number;
  deadline: Date;
  privacy_mode: PrivacyMode;
  receivers: Array<{
    name: string;
    pix_key: string;
    percentage_or_amount_cents: number;
  }>;
}

interface ParticipantInput {
  display_name: string;
  pix_key: string;
  wants_refund?: boolean;
}

export interface RateioSummary {
  id: string;
  title: string;
  deadline: Date;
  privacy_mode: PrivacyMode;
  status: RateioStatus;
  total_amount_cents: number;
  contributed_cents: number;
  progress_percentage: number;
  participants: Array<{
    display_name: string;
    contribution_status: ContributionStatus;
    contributed_cents?: number;
  }>;
  receivers: Array<{
    name: string;
    percentage_or_amount_cents: number;
  }>;
}

function sanitizeParticipantName(participant: Participant, privacyMode: PrivacyMode, index: number): string {
  if (privacyMode === 'TOTAL') {
    return `P#${String(index + 1).padStart(3, '0')}`;
  }

  if (privacyMode === 'PARCIAL') {
    return participant.participant_identifier;
  }

  return participant.display_name;
}

export function calculateProgress(participants: Participant[], totalAmountCents: number): {
  contributed_cents: number;
  progress_percentage: number;
} {
  const contributed = participants.reduce((acc, participant) => acc + participant.contributed_cents, 0);
  const percentage = totalAmountCents === 0 ? 0 : Math.min(100, Math.round((contributed / totalAmountCents) * 100));

  return {
    contributed_cents: contributed,
    progress_percentage: percentage
  };
}

export class RateioService {
  static async createRateio(data: RateioInput): Promise<Rateio> {
    if (data.total_amount_cents <= 0) {
      throw createError(400, 'Total amount must be greater than zero');
    }

    return prisma.rateio.create({
      data: {
        title: data.title,
        total_amount_cents: data.total_amount_cents,
        deadline: data.deadline,
        privacy_mode: data.privacy_mode ?? 'TOTAL',
        receivers: {
          create: data.receivers
        }
      }
    });
  }

  static async getRateioSummary(id: string): Promise<RateioSummary> {
    const rateio = await prisma.rateio.findUnique({
      where: { id },
      include: {
        participants: true,
        receivers: true
      }
    });

    if (!rateio) {
      throw createError(404, 'Rateio not found');
    }

    const { contributed_cents, progress_percentage } = calculateProgress(
      rateio.participants,
      rateio.total_amount_cents
    );

    const participants = rateio.participants.map((participant, index) => ({
      display_name: sanitizeParticipantName(participant, rateio.privacy_mode, index),
      contribution_status: participant.contribution_status,
      contributed_cents:
        rateio.privacy_mode === 'ABERTO' || rateio.privacy_mode === 'PARCIAL'
          ? participant.contributed_cents
          : undefined
    }));

    return {
      id: rateio.id,
      title: rateio.title,
      deadline: rateio.deadline,
      privacy_mode: rateio.privacy_mode,
      status: rateio.status,
      total_amount_cents: rateio.total_amount_cents,
      contributed_cents,
      progress_percentage,
      participants: participants as RateioSummary['participants'],
      receivers: rateio.receivers.map((receiver) => ({
        name: receiver.name,
        percentage_or_amount_cents: receiver.percentage_or_amount_cents
      }))
    };
  }

  static async addParticipant(rateioId: string, payload: ParticipantInput): Promise<Participant> {
    const rateio = await prisma.rateio.findUnique({ where: { id: rateioId } });

    if (!rateio) {
      throw createError(404, 'Rateio not found');
    }

    if (rateio.status !== 'ATIVO') {
      throw createError(400, 'Rateio is not active');
    }

    const count = await prisma.participant.count({ where: { rateio_id: rateioId } });
    const identifier = `P#${String(count + 1).padStart(3, '0')}`;

    return prisma.participant.create({
      data: {
        rateio_id: rateioId,
        display_name: payload.display_name,
        pix_key: payload.pix_key,
        wants_refund: payload.wants_refund ?? false,
        participant_identifier: identifier
      }
    });
  }

  static async updateRateioProgress(rateioId: string): Promise<void> {
    const rateio = await prisma.rateio.findUnique({
      where: { id: rateioId },
      include: { participants: true }
    });

    if (!rateio) {
      return;
    }

    const { contributed_cents, progress_percentage } = calculateProgress(
      rateio.participants,
      rateio.total_amount_cents
    );

    const data: Partial<Rateio> = {};

    if (progress_percentage >= 100 && rateio.status !== 'DISPARADO_AUTOMATICO') {
      data.status = 'DISPARADO_AUTOMATICO';
    }

    if (Object.keys(data).length > 0) {
      await prisma.rateio.update({
        where: { id: rateioId },
        data
      });
    }
  }

  static async cancelRateio(rateioId: string): Promise<Rateio> {
    return prisma.rateio.update({
      where: { id: rateioId },
      data: { status: 'CANCELADO' }
    });
  }
}
