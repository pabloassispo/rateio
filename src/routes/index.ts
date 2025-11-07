import { Router } from 'express';

import { AdminController } from '../controllers/admin.controller.js';
import { RateioController } from '../controllers/rateio.controller.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { createQrRateLimiter } from '../middlewares/rateLimit.js';
import { pagarmeWebhookRouter } from '../webhooks/pagarme';

const router = Router();

router.get('/', (req, res) => {
  res.json({
    message: 'FamilyOS Rateio PIX API',
    version: '0.1.0',
    endpoints: {
      rateios: {
        'POST /api/rateios': 'Criar rateio',
        'GET /api/rateios/:id': 'Buscar rateio',
        'POST /api/rateios/:id/participants': 'Adicionar participante',
        'POST /api/rateios/:id/participants/:participantId/intent': 'Criar intent de pagamento',
        'POST /api/rateios/:id/cancel': 'Cancelar rateio'
      },
      webhooks: {
        'POST /api/webhooks/pagarme': 'Webhook Pagarme'
      },
      admin: {
        'GET /api/admin/metrics': 'Métricas administrativas'
      }
    }
  });
});

router.post('/rateios', asyncHandler(RateioController.createRateio));
router.get('/rateios/:id', asyncHandler(RateioController.getRateio));
router.post('/rateios/:id/participants', asyncHandler(RateioController.addParticipant));
router.post(
  '/rateios/:id/participants/:participantId/intent',
  createQrRateLimiter,
  asyncHandler(RateioController.createPaymentIntent)
);
router.post('/rateios/:id/cancel', asyncHandler(RateioController.cancelRateio));

router.post('/webhooks/pagarme', asyncHandler(pagarmeWebhookRouter));

router.get('/admin/metrics', asyncHandler(AdminController.metrics));

export default router;
