import cron from 'node-cron';

import { prisma } from '../config/prisma.js';
import { calculateProgress } from '../services/rateio.service.js';

export function startProgressChecker(): void {
  cron.schedule('*/10 * * * *', async () => {
    const activeRateios = await prisma.rateio.findMany({ include: { participants: true } });

    await Promise.all(
      activeRateios.map(async (rateio) => {
        const { progress_percentage } = calculateProgress(rateio.participants, rateio.total_amount_cents);
        if (progress_percentage >= 100) {
          if (rateio.status === 'ATIVO') {
            await prisma.rateio.update({
              where: { id: rateio.id },
              data: { status: 'FECHADO' }
            });
          } else if (rateio.status === 'FECHADO') {
            await prisma.rateio.update({
              where: { id: rateio.id },
              data: { status: 'DISPARADO_AUTOMATICO' }
            });
          }
        }
      })
    );
  });
}
