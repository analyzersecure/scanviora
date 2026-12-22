BEGIN;

CREATE TABLE IF NOT EXISTS public.scanviora_retained_contract (
  id uuid PRIMARY KEY,
  "sourceContractId" text NOT NULL,
  "workspaceFingerprint" text NOT NULL CHECK ("workspaceFingerprint" ~ '^[0-9a-f]{64}$'),
  "contractType" text NOT NULL,
  status text NOT NULL,
  data json,
  "outputFilePath" text,
  "retentionReason" text NOT NULL CHECK (length(trim("retentionReason")) > 0),
  "retainUntil" date,
  "retainedAt" timestamptz NOT NULL DEFAULT now(),
  "storedPath" text NOT NULL
);

CREATE INDEX IF NOT EXISTS scanviora_retained_contract_fingerprint_idx
  ON public.scanviora_retained_contract ("workspaceFingerprint", "retainedAt" DESC);

COMMIT;
