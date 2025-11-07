import express, { Request, Response } from 'express';
import cors from 'cors';
import routes from './routes';

const app = express();

// === Configurações básicas ===
app.use(cors());
app.use(express.json());

// === WEBHOOK PAGAR.ME ===
// Este endpoint recebe notificações automáticas do Pagar.me (ex: pagamento PIX aprovado)
app.post('/webhooks/pagarme', (req: Request, res: Response) => {
  console.log('🔔 [WEBHOOK PAGAR.ME] Recebido evento:');
  console.log({
    event: req.body?.event || req.body?.type || 'unknown',
    id: req.body?.id,
    status: req.body?.data?.status,
    fullBody: req.body,
  });

  // Aqui você pode tratar os eventos PIX, ex:
  // if (req.body?.data?.status === 'paid') { atualizar banco de dados etc. }

  return res.status(200).json({ ok: true });
});

// === Rotas principais ===
app.use('/api', routes);

// === Exportação para o servidor ===
export default app;
