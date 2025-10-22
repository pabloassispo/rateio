import type { Request, Response } from 'express';

import { prisma } from '../config/prisma.js';
import { calculateProgress } from '../services/rateio.service.js';

export class AdminController {
  static async metrics(_req: Request, res: Response): Promise<void> {
    const [active, allRateios] = await Promise.all([
      prisma.rateio.count({ where: { status: 'ATIVO' } }),
      prisma.rateio.findMany({ include: { participants: true } })
    ]);

    const completed = allRateios.filter((rateio) => {
      const { progress_percentage } = calculateProgress(rateio.participants, rateio.total_amount_cents);
      return progress_percentage >= 100;
    }).length;

    const total = allRateios.length || 1;
    const completionRate = Number(((completed / total) * 100).toFixed(2));

    const mrr = allRateios.reduce((acc, rateio) => {
      const { contributed_cents } = calculateProgress(rateio.participants, rateio.total_amount_cents);
      return acc + contributed_cents;
    }, 0);

    const cac = Math.round((mrr / (allRateios.length || 1)) * 0.1);

    res.json({
      active_rateios: active,
      completion_rate: completionRate,
      faux_mrr_cents: mrr,
      simulated_cac_cents: cac
    });
  }
}
