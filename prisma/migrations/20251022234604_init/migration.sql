-- CreateEnum
CREATE TYPE "RateioStatus" AS ENUM ('ATIVO', 'FECHADO', 'DISPARADO_AUTOMATICO', 'CANCELADO', 'INATIVO');

-- CreateEnum
CREATE TYPE "PrivacyMode" AS ENUM ('TOTAL', 'PARCIAL', 'ABERTO');

-- CreateEnum
CREATE TYPE "ContributionStatus" AS ENUM ('PENDING', 'PAID', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'REFUNDED', 'FAILED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'PAID', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rateios" (
    "id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "total_amount_cents" INTEGER NOT NULL,
    "deadline" TIMESTAMP(3),
    "privacy_mode" "PrivacyMode" NOT NULL,
    "status" "RateioStatus" NOT NULL DEFAULT 'ATIVO',
    "slug" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rateios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receivers" (
    "id" TEXT NOT NULL,
    "rateio_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "pix_key" TEXT NOT NULL,
    "percentage_or_amount_cents" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "participants" (
    "id" TEXT NOT NULL,
    "rateio_id" TEXT NOT NULL,
    "display_name" TEXT,
    "participant_identifier" TEXT NOT NULL,
    "pix_key" TEXT,
    "wants_refund" BOOLEAN NOT NULL DEFAULT false,
    "contributed_cents" INTEGER NOT NULL DEFAULT 0,
    "contribution_status" "ContributionStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_intents" (
    "id" TEXT NOT NULL,
    "participant_id" TEXT NOT NULL,
    "pagarme_order_id" TEXT,
    "pagarme_payment_id" TEXT,
    "qr_code" TEXT,
    "copy_paste" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMP(3),
    "pagarme_snapshot" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_intents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_logs" (
    "id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "signature_header" TEXT,
    "raw_payload" JSONB NOT NULL,
    "processed_ok" BOOLEAN NOT NULL DEFAULT false,
    "processed_at" TIMESTAMP(3),
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" TEXT NOT NULL,
    "payment_intent_id" TEXT NOT NULL,
    "pagarme_refund_id" TEXT,
    "amount_cents" INTEGER NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "raw_payload" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "rateios_slug_key" ON "rateios"("slug");

-- CreateIndex
CREATE INDEX "receivers_rateio_id_idx" ON "receivers"("rateio_id");

-- CreateIndex
CREATE INDEX "participants_rateio_id_idx" ON "participants"("rateio_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_intents_pagarme_payment_id_key" ON "payment_intents"("pagarme_payment_id");

-- CreateIndex
CREATE INDEX "payment_intents_participant_id_idx" ON "payment_intents"("participant_id");

-- CreateIndex
CREATE INDEX "payment_intents_pagarme_order_id_idx" ON "payment_intents"("pagarme_order_id");

-- CreateIndex
CREATE INDEX "refunds_payment_intent_id_idx" ON "refunds"("payment_intent_id");

-- AddForeignKey
ALTER TABLE "rateios" ADD CONSTRAINT "rateios_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivers" ADD CONSTRAINT "receivers_rateio_id_fkey" FOREIGN KEY ("rateio_id") REFERENCES "rateios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participants" ADD CONSTRAINT "participants_rateio_id_fkey" FOREIGN KEY ("rateio_id") REFERENCES "rateios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_intent_id_fkey" FOREIGN KEY ("payment_intent_id") REFERENCES "payment_intents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
