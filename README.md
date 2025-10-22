# FamilyOS Rateio Pix

API em Node.js + TypeScript para criação e gestão de rateios com integração ao Pagar.me via Pix.

## Stack

- Node.js 18+
- TypeScript
- Express
- PostgreSQL
- Prisma ORM
- Jest + Supertest
- ESLint + Prettier
- node-cron para tarefas periódicas

## Variáveis de ambiente

| Variável | Descrição |
| --- | --- |
| `DATABASE_URL` | URL de conexão com o PostgreSQL. Ex: `postgresql://user:pass@localhost:5432/familyos-rateio-pix?schema=public` |
| `PAGARME_API_KEY` | Chave privada da API Pagar.me usada para autenticar a criação de orders. |
| `PAGARME_BASE_URL` | URL base da API Pagar.me. Default: `https://api.pagar.me/core/v5`. |
| `WEBHOOK_SECRET` | Segredo usado para validar a assinatura HMAC (`x-hub-signature`). |
| `APP_BASE_URL` | URL pública da aplicação para gerar links de compartilhamento. |

Copie o arquivo `.env.example` como ponto de partida:

```bash
cp .env.example .env
```

## Configuração do ambiente local

```bash
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run dev
```

A API sobe em `http://localhost:3333` e expõe os endpoints sob `/api`.

### Docker Compose

```bash
docker-compose up --build
```

O serviço `postgres` inicia com usuário e senha `postgres`. Ajuste as variáveis conforme necessário.

## Endpoints principais

Documentação OpenAPI (resumo):

| Método | Rota | Descrição |
| --- | --- | --- |
| `POST` | `/api/rateios` | Cria um rateio. Payload mínimo: `{ title, total_amount_cents, deadline, privacy_mode, receivers[] }`. Opcional `creator` para gerar QR imediato. Retorna `share_url`, `rateio` e `payment_intent` (qr + copy-paste). |
| `GET` | `/api/rateios/{id}` | Consulta resumo do rateio com progresso, aplicando regras de privacidade (`TOTAL`, `PARCIAL`, `ABERTO`). |
| `POST` | `/api/rateios/{id}/participants` | Adiciona participante validando chave Pix. |
| `POST` | `/api/rateios/{id}/participants/{pid}/intent` | Gera payment intent Pix no Pagar.me. Retorna `qr_code` e `copy_paste`. Rate limit aplicado. |
| `POST` | `/api/rateios/{id}/cancel` | Cancela rateio (preparando reembolsos). |
| `POST` | `/api/webhooks/pagarme` | Recebe eventos do Pagar.me. Valida assinatura com `WEBHOOK_SECRET`. Atualiza participantes, intents e status do rateio. |
| `GET` | `/api/admin/metrics` | Métricas básicas: nº rateios ativos, % concluídos, MRR fake e CAC simulado. |

### Fluxo crítico

1. **Criação de Payment Intent:** `POST /rateios/{id}/participants/{pid}/intent` chama `POST /orders` da API Pagar.me com `payment_method: "pix"`. Os campos `order_id`, `payment.id`, `qr_code` e `pix_copia_e_cola` são persistidos em `PaymentIntent`.
2. **Webhook `payment.paid` / `order.paid`:** Atualiza `Participant.contribution_status = PAID`, soma `contributed_cents` e recalcula progresso. Ao atingir 100%, o rateio muda para `DISPARADO_AUTOMATICO` e o serviço registra a liberação dos repasses (utilize transfers/split do Pagar.me em produção; nesta POC apenas documentado via `PagarmeService.recordAutomaticPayout`).
3. **Segurança:**
   - Chaves Pix validadas via regex abrangendo CPF/CNPJ, email, EVP.
   - Rate limit (10 req/min) para geração de QR.
   - Webhooks gravados em `WebhookLog` com payload bruto e resultado.
   - Recomenda-se criptografar `pix_key` e dados sensíveis em produção (ex.: PG crypto/vault).

## Testes

```bash
npm test
```

Os testes cobrem o cálculo de progresso, a transição de status `ATIVO -> FECHADO -> DISPARADO_AUTOMATICO` e o fluxo integrado de
criação de rateio, participante, payment intent e processamento do webhook `payment.paid` simulando a liberação automática de
pagamentos.

## Coleção Postman

1. Importe o arquivo `postman/familyos-rateio-pix.postman_collection.json` no Postman (`Import > Upload Files`).
2. Defina as variáveis da coleção:
   - `baseUrl`: normalmente `http://localhost:3333` em desenvolvimento.
   - `rateioId`, `participantId`: preenchidos com os IDs retornados pela API após criar o rateio e o participante.
   - `pagarmePaymentId` e `pagarmeOrderId`: use os valores devolvidos pelo endpoint de criação de payment intent para reutilizar no
     webhook.
   - `pagarmeBasicAuth`: defina como o Base64 de `api_key:` para testar o endpoint de refund direto na API do Pagar.me.
3. Execute os requests na ordem indicada (criar rateio → adicionar participante → criar payment intent → webhook) para simular o
   fluxo completo. O request de cancelamento atualiza o status do rateio para `CANCELADO` e o de refund envia a chamada para o
   endpoint de reembolso do Pagar.me (útil em ambientes de sandbox).

## Lint/Format

```bash
npm run lint
npm run format
```

## Scheduler

O worker `src/workers/progress-checker.ts` usa `node-cron` (10/10 minutos) para revisar rateios ativos e marcar como `DISPARADO_AUTOMATICO` quando o progresso alcançar 100%.

## Configurando webhooks no Pagar.me

1. Em **Pagar.me Dashboard > Webhooks**, cadastre a URL `https://<sua-api>/api/webhooks/pagarme`.
2. Defina o mesmo segredo configurado em `WEBHOOK_SECRET`.
3. Selecione eventos `payment.paid` e `order.paid`.
4. Use o log em `WebhookLog` para auditoria e retentativas manuais.

## Scripts úteis

| Script | Descrição |
| --- | --- |
| `npm run dev` | Inicia API com `ts-node-dev`.
| `npm run build` | Compila TypeScript para `dist/`.
| `npm run test:watch` | Roda Jest em modo watch.
| `npm run lint` | Executa ESLint.
| `npm run format` | Aplica Prettier. |

## Migrações Prisma

```bash
npx prisma migrate dev --name <nome>
# Para produção
npx prisma migrate deploy
```

Os artefatos gerados vivem em `prisma/migrations`. O cliente é atualizado via `npm run prepare`.

## Segurança adicional

- Configure HTTPS e header `X-Forwarded-*` se usar proxies.
- Armazene segredos (API Key, webhook secret) em cofre/vault.
- Para criptografia de chaves Pix utilize extensão `pgcrypto` ou provedor externo.

