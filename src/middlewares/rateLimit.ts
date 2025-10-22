import rateLimit from 'express-rate-limit';

export const createQrRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many QR code generation requests, please try again later.'
});
