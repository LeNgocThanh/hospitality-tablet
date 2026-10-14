CREATE TABLE IF NOT EXISTS payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  "targetType" varchar NOT NULL,
  "targetId" varchar NOT NULL,
  reference varchar NOT NULL,
  "expectedAmount" numeric(14,2) NOT NULL DEFAULT 0,
  "receivedAmount" numeric(14,2),
  currency varchar NOT NULL DEFAULT 'VND',
  status varchar NOT NULL DEFAULT 'pending',
  source varchar NOT NULL DEFAULT 'vietqr',
  "providerTransactionId" varchar,
  "transferContent" varchar,
  "matchedAt" timestamp,
  "confirmedAt" timestamp,
  "confirmedBy" varchar,
  note text,
  metadata jsonb NOT NULL DEFAULT '{}',
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_hotel ON payment_transactions ("hotelId");
CREATE INDEX IF NOT EXISTS idx_payment_transactions_target ON payment_transactions ("targetType", "targetId");
CREATE INDEX IF NOT EXISTS idx_payment_transactions_reference ON payment_transactions (reference);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_status ON payment_transactions (status);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_provider_txn ON payment_transactions ("providerTransactionId");
