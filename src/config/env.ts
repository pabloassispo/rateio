import 'dotenv/config';

export const env = {
  databaseUrl: process.env.DATABASE_URL ?? '',
  pagarmeApiKey: process.env.PAGARME_API_KEY ?? '',
  pagarmeBaseUrl: process.env.PAGARME_BASE_URL ?? 'https://api.pagar.me/core/v5',
  webhookSecret: process.env.WEBHOOK_SECRET ?? '',
  appBaseUrl: process.env.APP_BASE_URL ?? 'http://localhost:3000'
};

export function assertEnv(): void {
  const missing: string[] = [];
  if (!env.databaseUrl) missing.push('DATABASE_URL');
  if (!env.pagarmeApiKey) missing.push('PAGARME_API_KEY');
  if (!env.webhookSecret) missing.push('WEBHOOK_SECRET');
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}
