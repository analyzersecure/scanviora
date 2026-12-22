BEGIN;

CREATE SCHEMA IF NOT EXISTS auth;
SELECT pg_advisory_xact_lock(hashtext('scanviora-auth-schema-v1'));

CREATE TABLE IF NOT EXISTS auth."user" (
  "id" text NOT NULL PRIMARY KEY,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL,
  "image" text,
  "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "firstName" text NOT NULL,
  "lastName" text NOT NULL,
  "phone" text,
  "company" text,
  "role" text
);

CREATE TABLE IF NOT EXISTS auth."session" (
  "id" text NOT NULL PRIMARY KEY,
  "expiresAt" timestamptz NOT NULL,
  "token" text NOT NULL UNIQUE,
  "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES auth."user" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auth."account" (
  "id" text NOT NULL PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES auth."user" ("id") ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope" text,
  "password" text,
  "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS auth."verification" (
  "id" text NOT NULL PRIMARY KEY,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS auth.workspace (
  "id" text NOT NULL PRIMARY KEY,
  "name" text NOT NULL,
  "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS auth.workspace_member (
  "id" text NOT NULL PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES auth.workspace ("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES auth."user" ("id") ON DELETE CASCADE,
  "role" text NOT NULL,
  "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  UNIQUE ("workspaceId", "userId")
);

ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS "phone" text;
ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS "company" text;
ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS "role" text;

CREATE INDEX IF NOT EXISTS session_userId_idx ON auth."session" ("userId");
CREATE INDEX IF NOT EXISTS account_userId_idx ON auth."account" ("userId");
CREATE INDEX IF NOT EXISTS verification_identifier_idx ON auth."verification" ("identifier");
CREATE INDEX IF NOT EXISTS workspace_member_userId_idx ON auth.workspace_member ("userId");
CREATE INDEX IF NOT EXISTS workspace_member_workspaceId_idx ON auth.workspace_member ("workspaceId");

COMMIT;
