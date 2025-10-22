import { Router } from 'express';

import { AdminController } from '../controllers/admin.controller.js';
import { RateioController } from '../controllers/rateio.controller.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { createQrRateLimiter } from '../middlewares/rateLimit.js';
import { pagarmeWebhookHandler } from '../webhooks/pagarme.js';

const router = Router();

router.post('/rateios', asyncHandler(RateioController.createRateio));
router.get('/rateios/:id', asyncHandler(RateioController.getRateio));
router.post('/rateios/:id/participants', asyncHandler(RateioController.addParticipant));
router.post(
  '/rateios/:id/participants/:participantId/intent',
  createQrRateLimiter,
  asyncHandler(RateioController.createPaymentIntent)
);
router.post('/rateios/:id/cancel', asyncHandler(RateioController.cancelRateio));

router.post('/webhooks/pagarme', asyncHandler(pagarmeWebhookHandler));

router.get('/admin/metrics', asyncHandler(AdminController.metrics));

export default router;
