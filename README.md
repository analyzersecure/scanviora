# ScanViora

**A full-stack document workspace for turning scans into reviewed records and Czech employment contracts.**

ScanViora brings document capture, AI-assisted extraction, identity matching and contract preparation into one workflow. A user can review extracted fields before saving a record. In a batch, files with insufficient evidence can stay unresolved for manual review.

![Dashboard for a fictional workspace](docs/screenshots/app.png)

| Choose a document type | Import a batch |
| --- | --- |
| ![Passport, visa, ID and residence permit options](docs/screenshots/new.png) | ![Batch upload and review counters](docs/screenshots/batch-import.png) |

![Contract Studio with a Czech agreement and unfilled template fields](docs/screenshots/contract-templates.png)

These screenshots show a local account with synthetic details. External OCR is disabled in this demo.

## How a scan becomes a record

1. **Capture.** The React client accepts a document or a batch. Users can also connect Google Drive when the integration is configured.
2. **Recognize.** Fastify resolves the workspace from the authenticated session. The OCR layer validates media, checks quotas and calls Gemini through a server-side adapter. The batch pipeline tracks progress and caches OCR results.
3. **Review.** Normalization, machine-readable zone parsing and identity matching help organize candidate records. Users can inspect the result and correct fields before confirmation.
4. **Use the record.** The workspace links people, scans and documents. Contract Studio supports Czech DPP and HPP agreements, PDF previews and signing workflows.

## Architecture

~~~mermaid
flowchart LR
    UI[React + TypeScript] -->|HTTP + session cookie| API[Fastify]
    API --> Auth[Better Auth]
    Auth --> DB[(PostgreSQL)]
    API --> Work[Workspace services]
    Work --> DB
    Work --> Files[Local document storage]
    Work --> OCR[OCR and batch processing]
    OCR -. optional .-> Gemini[Google Gemini]
    Work -. optional .-> Drive[Google Drive]
    Work --> PDF[Contracts and signing]
~~~

| Area | Source | Design |
| --- | --- | --- |
| Web | [src](src) | React 19, React Router, Vite, English, Czech and Russian UI |
| HTTP and sessions | [server/index.ts](server/index.ts), [server/auth](server/auth) | Fastify, Better Auth, workspace access checks and optional email verification |
| AI | [Gemini adapter](server/ai/geminiProvider.ts), [OCR](server/ocr), [batch jobs](server/batch) | Structured responses, request limits, deduplication and review states |
| Persistence | [Prisma contract](src/prisma/contract.prisma), [migrations](migrations), [auth SQL](deploy/postgres) | PostgreSQL, separate auth schema, workspace-scoped records and filesystem storage |
| Documents | [contracts](server/contracts), [signing](server/signing) | Sharp, PDFKit, pdf-lib, QR codes and optional Czech ARES company lookup |
| Experiments | [recognition-lab](recognition-lab) | Separate Azure Document Intelligence prototype with offline synthetic tests |

Useful API entry points include GET /api/auth-status, GET /api/workspace/me, POST /api/workspace/ocr/recognize and POST /api/workspace/documents/confirm. Vite proxies /api and /health to the local backend.

## Run locally

Use Node.js 24, npm and PostgreSQL 16. Create an empty local database owned by a role that can create schemas. For example, with PostgreSQL command-line tools and an administrative account available:

~~~sh
createuser --pwprompt demo
createdb --owner=demo scanviora
npm ci
node -e "require('node:fs').copyFileSync('.env.example','.env',1)"
node -p "require('node:crypto').randomBytes(48).toString('hex')"
~~~

Set BETTER_AUTH_SECRET in .env to the generated value. Update DATABASE_URL with your local role, URL-encoded password, host, port and database name. Use a disposable database for testing.

~~~sh
npm run db:migrate
npm run start:api
~~~

In another terminal, run:

~~~sh
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
~~~

Open [the registration page](http://localhost:5173/auth?mode=register), create a fictional account and visit [the workspace](http://localhost:5173/app). Use localhost consistently for the browser session. The API listens on 127.0.0.1:3001. Registration is open and email verification is disabled for local evaluation only.

## Optional integrations

- **Gemini** requires GEMINI_API_KEY and an enabled processing gate. For a controlled test, use SCANVIORA_DEPLOYMENT_PROFILE=verification and GEMINI_DOCUMENT_PROCESSING_TEST_MODE=1. Choose a supported GEMINI_MODEL if needed. Requests send document content to Google and may incur charges.
- **Google sign-in and Drive** use separate OAuth settings. Drive requires its own encryption key and processing approval. See [feature gates](server/compliance/featureReleaseGates.ts).
- **Email** requires SCANVIORA_SMTP_URL and SCANVIORA_MAIL_FROM for delivery. The Azure lab uses separate DOCUMENT_INTELLIGENCE credentials.

Keep credentials server-side. Use synthetic documents only. The sample legal pages contain placeholder contacts. This portfolio excludes private deployment tools, credentials, user files and database contents.

## Verification

| Command | Coverage |
| --- | --- |
| npm run check | Lint, Node tests, legal configuration checks, both TypeScript targets and Vite build |
| npm run test:db:integration | Account deletion, batch assignment and workspace isolation against the migrated test database |
| npm run test:lab | Offline recognition and grouping scenarios with simulated Azure responses |
| npm run test:smoke | Live API readiness, session checks and legacy route isolation |
| npm audit --omit=dev | Runtime dependency audit |

The UI and local account flow work without cloud credentials. Live provider accuracy, mail delivery and deployment readiness require separate validation. The Prisma CLI uses a pinned release candidate. Review development dependency advisories before using the toolchain in CI.
