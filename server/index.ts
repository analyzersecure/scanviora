import "dotenv/config";
import { recognizeForDocScan } from './local-ai/legacyOcrBridge';
import { GeminiConfigurationError } from './ai/geminiProvider';
import {
  GEMINI_REQUIRED_RELEASE_CONFIGURATION,
  geminiDocumentProcessingUnavailableReason,
  resolveGeminiDocumentProcessing,
} from './compliance/featureReleaseGates';
import Fastify from "fastify";
import { registerHppContractRoutes } from "./contracts/hpp/hppRoutes";
import { registerDocumentTrashRoutes } from './document-trash/documentTrashRoutes';
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { db } from "../src/prisma/db";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  access,
  mkdir,
  readFile,
  readdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { registerAresCompanyRoutes } from "./contracts/aresCompanyRoutes";
import { registerContractTemplateStudioRoutes } from "./contracts/templateStudioRoutes";
import { registerGoogleDriveRoutes } from "./cloud/googleDrive";
import { registerContractArchiveRoutes } from "./contracts/contractArchive";
import { registerSavedDocumentEditorRoutes } from "./contracts/savedDocumentEditor";
import { registerMobileScanRoutes, registerWorkspaceMobileScanRoutes } from "./mobile/mobileScanSessions";
import { registerPersonTrashRoutes, isPersonTrashed } from "./trash/personTrash";
import { registerLegacyContractTrashRoutes, isLegacyContractTrashed } from "./trash/legacyContractTrash";
import { registerCascadeDeletionRoutes, isPersonCascadePurging } from "./admin/cascadeDeletion";
import { registerRemoteSigningRoutes } from "./signing/remoteSigning";
import { registerEmployerSignatureRoutes } from "./signing/employerSignatures";
import { registerBatchImportRoutes } from "./batch/batchRoutes";
import { registerDossierRoutes } from "./dossier/dossierRoutes";
import { registerScanvioraAuthRoutes } from "./auth/routes";
import { registerScanvioraWorkspaceRoutes } from "./auth/workspace";
import { registerScanvioraWorkspaceDataRoutes } from "./auth/workspaceData";
import { registerScanvioraWorkspaceDocumentRoutes } from "./auth/workspaceDocuments";
import { registerScanvioraWorkspaceUploadRoutes } from "./auth/workspaceUpload";
import { registerScanvioraWorkspacePreviewRoutes } from "./auth/workspacePreview";
import { registerScanvioraWorkspaceAresRoutes } from "./auth/workspaceAres"; // SCANVIORA_WORKSPACE_COMPAT_P0
import { registerScanvioraWorkspaceGeminiOcrRoutes } from "./auth/workspaceGeminiOcr";
import { registerAccountDeletionRoutes } from "./account/accountDeletion";
import { registerAndroidOcrRoutes } from "./android/androidOcrRoutes";
import { registerScanvioraWorkspaceDocumentConfirmRoutes } from "./auth/workspaceDocumentConfirm";
import { registerScanvioraWorkspaceDossierRoutes } from "./auth/workspaceDossier";
import { registerWorkspaceRemoteDraftRoutes } from "./auth/workspaceRemoteDrafts"; // SCANVIORA_C2_DRAFT_V1
import { registerWorkspaceContractRoutes } from "./auth/workspaceContracts";
import { registerWorkspaceStorageRoutes } from "./auth/workspaceStorage";
import { registerWorkspaceEditContextRoutes } from "./auth/workspaceEditContext";
import { registerWorkspaceTemplateRoutes } from "./auth/workspaceTemplateStudio"; // SCANVIORA_STAGE_C_V1
import { registerWorkspaceEmployerSignatureRoutes } from "./auth/workspaceEmployerSignatures";

import { Temporal } from "temporal-polyfill";
import { validateRuntimeEnvironment } from "./runtimeConfig";
import { registerHealthRoutes } from "./health";

/*
 * ---------------------------------------------------------
 * APP
 * ---------------------------------------------------------
 */

const app =
  Fastify({
    logger: true,
  });

const runtimeConfig = validateRuntimeEnvironment(process.env);
const PORT = runtimeConfig.port;
const API_HOST = runtimeConfig.host;

function legacyWorkspaceId(): string {
  const value = process.env.SCANVIORA_LEGACY_WORKSPACE_ID?.trim();
  if (!value) throw new Error('LEGACY_WORKSPACE_NOT_CONFIGURED');
  return value;
}

/* SCANVIORA_AUTH_EMAIL_V1: secure-phase gate (before any legacy route). */
// Phase 1 blocks every business API not listed below. Production configuration
// validates the auth/HTTPS/mail/database prerequisites before this gate starts.
app.addHook('onRequest', async (request, reply) => {
  if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') return;
  const url = request.url.split('?', 1)[0];
  if (request.method === 'OPTIONS') return;
  if (url.startsWith('/api/auth/') || url === '/api/auth-status') return;
  // Only the exact, fully session-checked Stage 2A endpoints are allowlisted.
  if ((url === '/api/workspace/me' && request.method === 'GET') ||
      (url === '/api/workspace/bootstrap' && request.method === 'POST')) return;
  // STAGE 2B.2A: only session-filtered metadata history, no scans/files/OCR.
  if (url === '/api/workspace/history' && request.method === 'GET') return;
  // SCANVIORA_PERSON_TRASH_WS_V2: exact routes, session checks inside workspaceData.
  if (url === '/api/workspace/people-trash' && request.method === 'GET') return;
  if (request.method === 'POST' && /^\/api\/workspace\/people-trash\/[0-9a-f-]{36}(?:\/restore)?$/i.test(url)) return;
  if (request.method === 'GET' && /^\/api\/workspace\/dossier\/[a-zA-Z0-9_-]{1,100}$/.test(url)) return;
  // STAGE 2B.2B-1: only exact tenant-scoped routes, never a broad /workspace/people/* prefix.
  const personDetail = /^\/api\/workspace\/people\/[a-zA-Z0-9_-]{1,100}$/.test(url);
  if ((url === '/api/workspace/people' && (request.method === 'GET' || request.method === 'POST')) ||
      (url === '/api/workspace/scans' && request.method === 'GET') ||
      (personDetail && (request.method === 'GET' || request.method === 'PATCH'))) return;
  if ((request.method === 'GET' && /^\/api\/workspace\/people\/[a-zA-Z0-9_-]{1,100}\/scans\/[a-zA-Z0-9_-]{1,100}\/edit-context$/.test(url)) ||
      (request.method === 'PATCH' && /^\/api\/workspace\/people\/[a-zA-Z0-9_-]{1,100}\/scans\/[a-zA-Z0-9_-]{1,100}\/corrected-fields$/.test(url))) return;
  // STAGE 2C.2: ONLY one authenticated, person-scoped image preview endpoint.
  if (request.method === 'GET' && /^\/api\/workspace\/people\/[a-zA-Z0-9_-]{1,100}\/scans\/[a-zA-Z0-9_-]{1,100}\/preview$/.test(url)) return;
  // Workspace document/scan CRUD and reversible trash (handlers enforce session + tenant).
  if (/^\/api\/workspace\/people\/[a-zA-Z0-9_-]{1,100}\/(?:documents|scans|document-trash|scan-trash)(?:\/[a-zA-Z0-9_-]{1,128}(?:\/restore)?)?$/.test(url) &&
      ['GET', 'POST', 'PATCH', 'DELETE'].includes(request.method)) return;
  // STAGE 2C.1: single session-checked upload route; NO media download routes.
  if (request.method === 'POST' && /^\/api\/workspace\/people\/[a-zA-Z0-9_-]{1,100}\/scans\/upload$/.test(url)) return;
  // SCANVIORA DRIVE PER USER V1: explicitly allow ONLY the workspace-protected Drive routes.
  // All six handlers enforce current Better Auth session + auth.workspace_member.
  const driveMethods = new Map<string, string>([
    ['/api/cloud/drive/status', 'GET'],
    ['/api/cloud/drive/compliance', 'GET'],
    ['/api/cloud/drive/connect', 'GET'],
    ['/api/cloud/drive/oauth/callback', 'GET'],
    ['/api/cloud/drive/files', 'GET'],
    ['/api/cloud/drive/disconnect', 'POST'],
  ]);
  if (driveMethods.get(url) === request.method ||
      (request.method === 'GET' && /^\/api\/cloud\/drive\/files\/[a-zA-Z0-9_-]{1,256}\/content$/.test(url))) return;
  if (url === '/api/cloud/drive/token' && request.method === 'POST') return;
  // Authenticated account deletion. The handlers verify the session, require
  // reauthentication and derive every workspace from server-side membership.
  if ((url === '/api/account/deletion/status' && request.method === 'GET') ||
      (url === '/api/account/delete' && request.method === 'POST')) return;
  // SCANVIORA_WORKSPACE_COMPAT_P0: exact authenticated ARES routes; legacy shared company API stays locked.
  if ((url === '/api/workspace/ares/search' && request.method === 'GET') ||
      (url === '/api/workspace/employer-profiles' && (request.method === 'GET' || request.method === 'POST'))) return;
  // SCANVIORA_STAGE_C_V1: allow only workspace-checked template CRUD routes.
  const templateRoute = /^\/api\/workspace\/contract-templates(?:\/([0-9a-f-]{36})(?:\/(revisions|restore))?|\/trash)?$/.exec(url);
  if (templateRoute && (
    (request.method === 'GET' && (url === '/api/workspace/contract-templates' || url === '/api/workspace/contract-templates/trash' || Boolean(templateRoute[1] && !templateRoute[2]))) ||
    (request.method === 'POST' && (url === '/api/workspace/contract-templates' || templateRoute[2] === 'revisions' || templateRoute[2] === 'restore')) ||
    (request.method === 'DELETE' && Boolean(templateRoute[1] && !templateRoute[2]))
  )) return;
  // SCANVIORA_C2_DRAFT_V1
  if (url === '/api/workspace/remote-drafts' && (request.method === 'GET' || request.method === 'POST')) return;
  if (url === '/api/workspace/remote-drafts/trash' && request.method === 'GET') return;
  if (request.method === 'DELETE' && /^\/api\/workspace\/remote-drafts\/[0-9a-f-]{36}$/.test(url)) return;
  if (request.method === 'POST' && /^\/api\/workspace\/remote-drafts\/[0-9a-f-]{36}\/restore$/.test(url)) return;
  if (request.method === 'GET' && /^\/api\/workspace\/remote-drafts\/[0-9a-f-]{36}$/.test(url)) return;
  // Authenticated desktop QR sessions; mobile pairing remains one-time-token protected.
  if ((url === '/api/workspace/mobile-scan/sessions' && request.method === 'POST') ||
      (request.method === 'GET' && /^\/api\/workspace\/mobile-scan\/sessions\/[0-9a-f-]{36}(?:\/(?:image|recognition))?$/i.test(url)) ||
      (request.method === 'DELETE' && /^\/api\/workspace\/mobile-scan\/sessions\/[0-9a-f-]{36}$/i.test(url)) ||
      (url === '/api/mobile-scan/open' && request.method === 'GET') ||
      (url === '/api/mobile-scan/pair' && request.method === 'POST') ||
      (request.method === 'POST' && /^\/api\/workspace\/mobile-scan\/sessions\/[0-9a-f-]{36}\/recognize$/i.test(url)) ||
      (request.method === 'POST' && /^\/api\/mobile-scan\/sessions\/[0-9a-f-]{36}\/image$/i.test(url))) return;
  if (url === '/api/workspace/storage/status' && request.method === 'GET') return;
  if (url === '/api/workspace/documents/confirm' && request.method === 'POST') return;
  if (url === '/api/workspace/ocr/recognize' && request.method === 'POST') return;
  if ((url === '/api/android/ocr/recognize' || url === '/api/android/final-image') &&
      request.method === 'POST') return;
  // SCANVIORA_BATCH_AUTH_V1: exact mass-import routes only. The nested batch
  // plugin independently requires a Better Auth owner session and filters every
  // manifest, person, item and commit by its bound workspaceId.
  if ((url === '/api/batch-imports' && (request.method === 'GET' || request.method === 'POST')) ||
      (request.method === 'GET' && url === '/api/batch-imports/worker-health') ||
      (request.method === 'GET' && url === '/api/batch-imports/people') ||
      (request.method === 'GET' && /^\/api\/batch-imports\/[a-zA-Z0-9_-]{1,128}$/.test(url)) ||
      (request.method === 'POST' && /^\/api\/batch-imports\/[a-zA-Z0-9_-]{1,128}\/(?:auto-assign|items|groups|groups\/assign|groups\/auto-assign|commit|resume|auto-start|cancel)$/.test(url)) ||
      (request.method === 'GET' && /^\/api\/batch-imports\/[a-zA-Z0-9_-]{1,128}\/items\/[a-zA-Z0-9_-]{1,128}\/image$/.test(url)) ||
      (request.method === 'PATCH' && /^\/api\/batch-imports\/[a-zA-Z0-9_-]{1,128}\/items\/[a-zA-Z0-9_-]{1,128}$/.test(url)) ||
      (request.method === 'POST' && /^\/api\/batch-imports\/[a-zA-Z0-9_-]{1,128}\/items\/[a-zA-Z0-9_-]{1,128}\/(?:retry|reject-match)$/.test(url))) return;
  // Workspace contract signing: exact UUID routes with handlers enforcing tenant scope.
  if (request.method === 'GET' && (url === '/api/workspace/contracts' || url === '/api/workspace/contracts/trash')) return;
  if (request.method === 'GET' && /^\/api\/workspace\/contracts\/[0-9a-f-]{36}$/i.test(url)) return;
  if (request.method === 'DELETE' && /^\/api\/workspace\/contracts\/[0-9a-f-]{36}$/i.test(url)) return;
  if (request.method === 'POST' && /^\/api\/workspace\/contracts\/[0-9a-f-]{36}\/(?:publish|reissue|revoke|reopen|restore)$/i.test(url)) return;
  if (request.method === 'GET' && /^\/api\/workspace\/contracts\/[0-9a-f-]{36}\/(?:pdf|editor-state|employee-preview|employer-preview)$/i.test(url)) return;
  // Workspace-scoped reusable employer signature library and contract application.
  if (url === '/api/workspace/employer-signatures' && (request.method === 'GET' || request.method === 'POST')) return;
  if (request.method === 'GET' && /^\/api\/workspace\/employer-signatures\/[A-Za-z0-9_-]{8,128}\/preview$/.test(url)) return;
  if (request.method === 'POST' && /^\/api\/workspace\/employer-signatures\/[A-Za-z0-9_-]{8,128}\/replace$/.test(url)) return;
  if (request.method === 'DELETE' && /^\/api\/workspace\/employer-signatures\/[A-Za-z0-9_-]{8,128}$/.test(url)) return;
  if (request.method === 'POST' && /^\/api\/workspace\/employer-signatures\/contracts\/[0-9a-f-]{36}\/apply$/i.test(url)) return;
  if (request.method === 'POST' && /^\/api\/public-signing\/(?:resolve|pdf|sign)$/.test(url)) return;
  // Local-only cascade purge settings and execution. Handlers independently
  // require loopback, trusted Origin, an admin key, a time-limited enable window
  // and explicit per-person confirmation. No generic admin API is unlocked.
  if (url === '/api/admin/cascade-delete/settings' && (request.method === 'GET' || request.method === 'POST')) return;
  if (request.method === 'DELETE' && /^\/api\/admin\/cascade-delete\/person\/[a-zA-Z0-9_-]{8,128}$/.test(url)) return;
  if (url.startsWith('/api/')) {
    return reply.code(423).header('Cache-Control', 'no-store').send({
      error: 'Private workspace locked until all data is isolated by authenticated workspaceId.',
      code: 'WORKSPACE_NOT_ISOLATED',
    });
  }
});


/*
 * IMPORTANT:
 * Storage is anchored to THIS server/index.ts file, not process.cwd().
 *
 * This removes the ambiguity caused by starting npm/tsx from another folder.
 * Wherever the process is started from, files will always go to:
 *
 *   <project>/server/storage/...
 */
const SERVER_DIR =
  path.dirname(
    fileURLToPath(
      import.meta.url
    )
  );

const STORAGE_ROOT =
  path.join(
    SERVER_DIR,
    "storage"
  );

const SCAN_STORAGE_DIR =
  path.join(
    STORAGE_ROOT,
    "scans"
  );

/*
 * Permanent human-readable local archive.
 *
 * Example:
 * server/storage/archive/<personId>/<scanId>/document.jpg
 * server/storage/archive/<personId>/<scanId>/metadata.json
 */
const SCAN_ARCHIVE_DIR =
  path.join(
    STORAGE_ROOT,
    "archive"
  );

const OCR_PENDING_STORAGE_DIR =
  path.join(
    STORAGE_ROOT,
    "ocr-pending"
  );

const OCR_BY_NAME_STORAGE_DIR =
  path.join(
    STORAGE_ROOT,
    "ocr-by-name"
  );

async function ensureStorageDirectories() {
  await Promise.all([
    mkdir(
      SCAN_STORAGE_DIR,
      {
        recursive: true,
      }
    ),

    mkdir(
      SCAN_ARCHIVE_DIR,
      {
        recursive: true,
      }
    ),

    mkdir(
      OCR_PENDING_STORAGE_DIR,
      {
        recursive: true,
      }
    ),

    mkdir(
      OCR_BY_NAME_STORAGE_DIR,
      {
        recursive: true,
      }
    ),
  ]);
}

async function directoryStatus(
  directory: string
) {
  try {
    await access(
      directory
    );

    const items =
      await readdir(
        directory
      );

    return {
      exists: true,
      items:
        items.length,
    };
  } catch {
    return {
      exists: false,
      items: 0,
    };
  }
}

let latestOcrImage:
  | {
      fileName: string;
      mimeType: string;
      buffer: Buffer;
      createdAt: number;
    }
  | null = null;

function pendingImagePath(
  fileName: string
) {
  const key =
    createHash("sha256")
      .update(fileName)
      .digest("hex");

  return path.join(
    OCR_PENDING_STORAGE_DIR,
    `${key}.bin`
  );
}

function imageKey(
  fileName: string
) {
  return createHash("sha256")
    .update(fileName)
    .digest("hex");
}

function durableOcrImagePath(
  fileName: string,
  mimeType?: string | null
) {
  return path.join(
    OCR_BY_NAME_STORAGE_DIR,
    `${imageKey(fileName)}${imageExtension(
      fileName,
      mimeType
    )}`
  );
}

function imageExtension(
  fileName: string,
  mimeType?: string | null
) {
  if (mimeType === "image/png") {
    return ".png";
  }

  if (mimeType === "image/webp") {
    return ".webp";
  }

  if (
    mimeType === "image/jpeg" ||
    mimeType === "image/jpg"
  ) {
    return ".jpg";
  }

  const ext =
    path.extname(fileName)
      .toLowerCase();

  if (
    ext === ".jpg" ||
    ext === ".jpeg"
  ) {
    return ".jpg";
  }

  if (ext === ".png") {
    return ".png";
  }

  if (ext === ".webp") {
    return ".webp";
  }

  return ".jpg";
}

function mimeTypeFromPath(
  filePath: string
) {
  const ext =
    path.extname(filePath)
      .toLowerCase();

  if (ext === ".png") {
    return "image/png";
  }

  if (ext === ".webp") {
    return "image/webp";
  }

  return "image/jpeg";
}

function safePathSegment(
  value: string
) {
  return value
    .replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    )
    .slice(0, 180);
}

function scanArchiveDirectory(
  personId: string,
  scanId: string
) {
  return path.join(
    SCAN_ARCHIVE_DIR,
    safePathSegment(personId),
    safePathSegment(scanId)
  );
}

function scanArchiveImagePath(
  personId: string,
  scanId: string,
  fileName: string,
  mimeType?: string | null
) {
  return path.join(
    scanArchiveDirectory(
      personId,
      scanId
    ),
    `document${imageExtension(
      fileName,
      mimeType
    )}`
  );
}

async function writeScanArchive(
  params: {
    personId: string;
    scanId: string;
    originalFileName: string;
    mimeType?: string | null;
    buffer: Buffer;
    source: string;
  }
) {
  const {
    personId,
    scanId,
    originalFileName,
    mimeType,
    buffer,
    source,
  } = params;

  const directory =
    scanArchiveDirectory(
      personId,
      scanId
    );

  await mkdir(
    directory,
    {
      recursive: true,
    }
  );

  const filePath =
    scanArchiveImagePath(
      personId,
      scanId,
      originalFileName,
      mimeType
    );

  await writeFile(
    filePath,
    buffer
  );

  const metadataPath =
    path.join(
      directory,
      "metadata.json"
    );

  await writeFile(
    metadataPath,
    JSON.stringify(
      {
        personId,
        scanId,
        originalFileName,
        mimeType:
          mimeType || null,
        filePath,
        bytes:
          buffer.length,
        archivedAt:
          new Date()
            .toISOString(),
        source,
      },
      null,
      2
    ),
    "utf8"
  );

  await db.orm.public.Scan
    .where({
      id: scanId,
    })
    .update({
      filePath,
      mimeType:
        mimeType || null,
    });

  console.log(
    `[SCAN_ARCHIVE] STORED personId=${personId} scanId=${scanId} bytes=${buffer.length} path=${filePath}`
  );

  return filePath;
}

/*
 * The backend archives exactly the image bytes received by /api/ocr.
 * At the moment Android still sends the full source photo; a separate
 * Android fix will switch this to the final APPLY/CROP derivative.
 * After
 * /api/confirm-document creates the Scan row, move a copy into
 * permanent scan storage keyed by scanId.
 *
 * No Android workflow change is required.
 */
async function stageOcrImage(
  fileName: string,
  mimeType: string,
  buffer: Buffer
) {
  await mkdir(
    OCR_PENDING_STORAGE_DIR,
    {
      recursive: true,
    }
  );

  await mkdir(
    OCR_BY_NAME_STORAGE_DIR,
    {
      recursive: true,
    }
  );

  const pendingPath =
    pendingImagePath(fileName);

  const durablePath =
    durableOcrImagePath(
      fileName,
      mimeType
    );

  await writeFile(
    pendingPath,
    buffer
  );

  /*
   * Keep a second durable copy keyed only by the filename.
   * This makes GET /api/scans/:scanId/image recoverable even if
   * the Scan row was created before filePath could be bound.
   */
  await writeFile(
    durablePath,
    buffer
  );

  latestOcrImage = {
    fileName,
    mimeType,
    buffer,
    createdAt:
      Date.now(),
  };

  console.log(
    `[SCAN_IMAGE] OCR_STORED name=${fileName} bytes=${buffer.length} path=${durablePath}`
  );

  return {
    pendingPath,
    durablePath,
  };
}

async function persistStagedScanImage(
  personId: string,
  scanId: string,
  fileName: string,
  mimeType?: string | null
) {
  const stagedPath =
    pendingImagePath(fileName);

  const durablePath =
    durableOcrImagePath(
      fileName,
      mimeType
    );

  let buffer:
    Buffer | null =
      null;

  let source =
    "none";

  try {
    buffer =
      await readFile(
        stagedPath
      );

    source =
      "pending-exact";
  } catch {
    try {
      buffer =
        await readFile(
          durablePath
        );

      source =
        "durable-by-name";
    } catch {
      const latest =
        latestOcrImage;

      const freshEnough =
        latest &&
        Date.now() -
          latest.createdAt <
          5 * 60 * 1000;

      if (
        latest &&
        freshEnough
      ) {
        buffer =
          latest.buffer;

        mimeType =
          latest.mimeType;

        source =
          `latest-ocr:${latest.fileName}`;
      }
    }
  }

  if (!buffer) {
    console.warn(
      `[SCAN_ARCHIVE] BIND_MISS personId=${personId} scanId=${scanId} confirmName=${fileName}`
    );

    return null;
  }

  const filePath =
    await writeScanArchive({
      personId,
      scanId,
      originalFileName:
        fileName,
      mimeType,
      buffer,
      source,
    });

  try {
    await unlink(
      stagedPath
    );
  } catch {
    // The durable OCR copy intentionally remains.
  }

  return filePath;
}

app.post(
  "/api/scans/:scanId/image",
  async (request, reply) => {
    try {
      const { scanId } =
        request.params as {
          scanId: string;
        };

      const scan =
        await db.orm.public.Scan
          .where({
            id: scanId,
          })
          .first();

      if (!scan) {
        return reply
          .code(404)
          .send({
            success: false,
            error: "Scan not found.",
          });
      }

      if (isPersonTrashed(scan.personId) || isPersonCascadePurging(scan.personId)) {
        return reply.code(410).send({ success:false, error:"Скан находится в корзине" });
      }

      const file =
        await request.file();

      if (!file) {
        return reply
          .code(400)
          .send({
            success: false,
            error: "No image uploaded.",
          });
      }

      const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
      ];

      if (
        !allowedTypes.includes(
          file.mimetype
        )
      ) {
        return reply
          .code(415)
          .send({
            success: false,
            error:
              "Only JPG, PNG and WEBP images are supported.",
          });
      }

      const buffer =
        await file.toBuffer();

      const filePath =
        await writeScanArchive({
          personId:
            scan.personId,
          scanId,
          originalFileName:
            file.filename,
          mimeType:
            file.mimetype,
          buffer,
          source:
            "manual-scan-image-upload",
        });

      return {
        success: true,
        scanId,
        fileName:
          path.basename(
            filePath
          ),
        imageUrl:
          `/api/scans/${scanId}/image`,
      };

    } catch (error) {
      request.log.error(error);

      return reply
        .code(500)
        .send({
          success: false,
          error:
            "Failed to store scan image.",
        });
    }
  }
);


function isModernUniqueScanFileName(
  fileName: string
) {
  return /^docscan_/i.test(
    fileName
  );
}

function scanImageCandidates(
  scan: {
    id: string;
    personId: string;
    originalFileName: string;
    mimeType?: string | null;
    filePath?: string | null;
  }
) {
  const archiveDir =
    scanArchiveDirectory(
      scan.personId,
      scan.id
    );

  const preferredArchivePath =
    scanArchiveImagePath(
      scan.personId,
      scan.id,
      scan.originalFileName,
      scan.mimeType
    );

  const candidates: string[] = [
    scan.filePath || "",
    preferredArchivePath,

    /*
     * Be tolerant of old/mismatched MIME metadata.
     * The archive folder is keyed by the immutable scanId, so any
     * document.* file inside it belongs to this exact Scan.
     */
    path.join(
      archiveDir,
      "document.jpg"
    ),
    path.join(
      archiveDir,
      "document.jpeg"
    ),
    path.join(
      archiveDir,
      "document.png"
    ),
    path.join(
      archiveDir,
      "document.webp"
    ),

    /*
     * V1/V2 legacy scanId storage.
     */
    path.join(
      SCAN_STORAGE_DIR,
      `${scan.id}.jpg`
    ),
    path.join(
      SCAN_STORAGE_DIR,
      `${scan.id}.jpeg`
    ),
    path.join(
      SCAN_STORAGE_DIR,
      `${scan.id}.png`
    ),
    path.join(
      SCAN_STORAGE_DIR,
      `${scan.id}.webp`
    ),
  ];

  /*
   * Modern Android names are unique (timestamp/id embedded in the name).
   * Therefore filename-keyed OCR recovery is safe for them.
   *
   * Do NOT do this for old imported filenames such as
   * photo_2026-09-20_04-12-57.jpg because several historical Scan rows
   * can share exactly the same filename.
   */
  if (
    isModernUniqueScanFileName(
      scan.originalFileName
    )
  ) {
    candidates.push(
      durableOcrImagePath(
        scan.originalFileName,
        scan.mimeType
      )
    );

    candidates.push(
      pendingImagePath(
        scan.originalFileName
      )
    );
  }

  return {
    preferredArchivePath,

    candidates:
      candidates.filter(
        (
          value,
          index,
          array
        ) =>
          Boolean(value) &&
          array.indexOf(value) ===
            index
      ),
  };
}

async function resolveScanImagePath(
  scan: {
    id: string;
    personId: string;
    originalFileName: string;
    mimeType?: string | null;
    filePath?: string | null;
  }
) {
  const {
    preferredArchivePath,
    candidates,
  } =
    scanImageCandidates(
      scan
    );

  for (
    const candidate
    of candidates
  ) {
    try {
      await access(
        candidate
      );

      return {
        storedPath:
          candidate,

        preferredArchivePath,

        candidates,
      };
    } catch {
      // Try the next known storage location.
    }
  }

  return {
    storedPath:
      null as string | null,

    preferredArchivePath,

    candidates,
  };
}

async function repairScanFilePathIfNeeded(
  scan: {
    id: string;
    personId: string;
    originalFileName: string;
    mimeType?: string | null;
    filePath?: string | null;
  },
  storedPath: string
) {
  if (
    scan.filePath ===
    storedPath
  ) {
    return;
  }

  try {
    await db.orm.public.Scan
      .where({
        id:
          scan.id,
      })
      .update({
        filePath:
          storedPath,
      });

    console.log(
      `[SCAN_IMAGE] FILEPATH_REPAIRED scanId=${scan.id} path=${storedPath}`
    );
  } catch (
    error
  ) {
    console.warn(
      `[SCAN_IMAGE] FILEPATH_REPAIR_FAILED scanId=${scan.id}`,
      error
    );
  }
}


async function ensureScanImageArchived(
  scan: {
    id: string;
    personId: string;
    originalFileName: string;
    mimeType?: string | null;
    filePath?: string | null;
  }
) {
  const resolved =
    await resolveScanImagePath(
      scan
    );

  if (
    !resolved.storedPath
  ) {
    return null;
  }

  const storedPath =
    resolved.storedPath;

  const archiveDirectory =
    path.resolve(
      scanArchiveDirectory(
        scan.personId,
        scan.id
      )
    );

  const resolvedStoredPath =
    path.resolve(
      storedPath
    );

  const alreadyInArchive =
    resolvedStoredPath ===
      archiveDirectory ||
    resolvedStoredPath.startsWith(
      `${archiveDirectory}${path.sep}`
    );

  if (
    alreadyInArchive
  ) {
    await repairScanFilePathIfNeeded(
      scan,
      storedPath
    );

    return storedPath;
  }

  try {
    const image =
      await readFile(
        storedPath
      );

    const archivedPath =
      await writeScanArchive({
        personId:
          scan.personId,

        scanId:
          scan.id,

        originalFileName:
          scan.originalFileName,

        mimeType:
          scan.mimeType,

        buffer:
          image,

        source:
          "automatic-person-history-repair",
      });

    console.log(
      `[SCAN_IMAGE] ARCHIVE_REPAIRED scanId=${scan.id} from=${storedPath} to=${archivedPath}`
    );

    return archivedPath;
  } catch (
    error
  ) {
    console.warn(
      `[SCAN_IMAGE] ARCHIVE_REPAIR_FAILED scanId=${scan.id}`,
      error
    );

    /*
     * The source file still exists, so preview can remain available
     * even if migration itself failed.
     */
    await repairScanFilePathIfNeeded(
      scan,
      storedPath
    );

    return storedPath;
  }
}

app.get(
  "/api/scans/:scanId/image",
  async (request, reply) => {
    try {
      const { scanId } =
        request.params as {
          scanId: string;
        };

      const scan =
        await db.orm.public.Scan
          .where({
            id: scanId,
          })
          .first();

      if (!scan) {
        console.warn(
          `[SCAN_IMAGE] GET_NO_SCAN scanId=${scanId}`
        );

        return reply
          .code(404)
          .send({
            success: false,
            error: "Scan not found.",
          });
      }

      if (isPersonTrashed(scan.personId) || isPersonCascadePurging(scan.personId)) {
        return reply.code(410).header("Cache-Control", "no-store")
          .send({ success:false, error:"Скан находится в корзине" });
      }

      const resolved =
        await resolveScanImagePath({
          id:
            scan.id,

          personId:
            scan.personId,

          originalFileName:
            scan.originalFileName,

          mimeType:
            scan.mimeType,

          filePath:
            scan.filePath,
        });

      const archivePath =
        resolved.preferredArchivePath;

      const candidates =
        resolved.candidates;

      let storedPath =
        resolved.storedPath;

      let image:
        Buffer | null =
          null;

      if (
        storedPath
      ) {
        try {
          image =
            await readFile(
              storedPath
            );
        } catch {
          storedPath =
            null;
        }
      }

      if (
        !storedPath ||
        !image
      ) {
        console.warn(
          `[SCAN_IMAGE] GET_MISS scanId=${scanId} fileName=${scan.originalFileName} candidates=${candidates.join(" | ")}`
        );

        return reply
          .code(404)
          .header(
            "Cache-Control",
            "no-store"
          )
          .send({
            success: false,
            error:
              "Scan image not found.",
            scanId,
            fileName:
              scan.originalFileName,
          });
      }

      /*
       * Self-heal V1/V2 images:
       * if the image was found in an older storage location,
       * archive it into the permanent Person/Scan folder and
       * update Scan.filePath automatically.
       */
      if (
        path.resolve(
          storedPath
        ) !==
        path.resolve(
          archivePath
        )
      ) {
        try {
          storedPath =
            await writeScanArchive({
              personId:
                scan.personId,
              scanId:
                scan.id,
              originalFileName:
                scan.originalFileName,
              mimeType:
                scan.mimeType,
              buffer:
                image,
              source:
                "automatic-legacy-migration",
            });
        } catch (migrationError) {
          request.log.warn(
            migrationError
          );
        }
      }

      await repairScanFilePathIfNeeded(
        {
          id:
            scan.id,

          personId:
            scan.personId,

          originalFileName:
            scan.originalFileName,

          mimeType:
            scan.mimeType,

          filePath:
            scan.filePath,
        },
        storedPath
      );

      console.log(
        `[SCAN_IMAGE] GET_HIT scanId=${scanId} bytes=${image.length} path=${storedPath}`
      );

      reply
        .header(
          "Cache-Control",
          "no-store"
        )
        .type(
          scan.mimeType ||
          mimeTypeFromPath(
            storedPath
          )
        );

      return reply.send(
        image
      );

    } catch (error) {
      request.log.error(error);

      return reply
        .code(500)
        .header(
          "Cache-Control",
          "no-store"
        )
        .send({
          success: false,
          error:
            "Failed to load scan image.",
        });
    }
  }
);

type WorkplaceHandoff = {
  id: string;
  personId: string;
  personDocumentId: string;
  scanId: string;
  createdAt: string;
};

let pendingWorkplaceHandoff: WorkplaceHandoff | null = null;

/*
 * ---------------------------------------------------------
 * SERVICES
 * ---------------------------------------------------------
 */

/*
 * ---------------------------------------------------------
 * PLUGINS
 * ---------------------------------------------------------
 */

await app.register(
  cors,
  {
    /*
     * V2: do not reflect arbitrary website origins while this single-user
     * localhost API can access a connected Google Drive account.
     * Android/native clients without an Origin header still work.
     */
    origin: (origin, callback) => {
      const cloudFrontend = (process.env.GOOGLE_DRIVE_FRONTEND_URL ||
        "http://localhost:5173").replace(/\/$/, "");
      const trusted = (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS ||
        "http://127.0.0.1:5173").split(",").map((value) => value.trim().replace(/\/$/, "")).filter(Boolean);
      const allowed = new Set([cloudFrontend, ...trusted]);
      callback(null, !origin || allowed.has(origin));
    },
    methods: ["GET", "HEAD", "POST", "PATCH", "DELETE",  "OPTIONS"],
    credentials: true,
  }
);

// Auth endpoints are independent of the legacy public-schema Prisma contract.
registerScanvioraAuthRoutes(app);
  registerAccountDeletionRoutes(app, STORAGE_ROOT);
registerScanvioraWorkspaceRoutes(app);
registerScanvioraWorkspaceDataRoutes(app);
registerScanvioraWorkspaceDocumentRoutes(app);

await app.register(
  multipart,
  {
    limits: {
      files: 1,

      fileSize:
        15 * 1024 * 1024,
    },
  }
);

// Register only after the multipart plugin has been installed.
registerScanvioraWorkspaceUploadRoutes(app);
registerScanvioraWorkspacePreviewRoutes(app);
registerScanvioraWorkspaceAresRoutes(app);
registerScanvioraWorkspaceGeminiOcrRoutes(app);
registerAndroidOcrRoutes(app, stageOcrImage);
registerScanvioraWorkspaceDocumentConfirmRoutes(app);
registerScanvioraWorkspaceDossierRoutes(app)
registerWorkspaceTemplateRoutes(app); // SCANVIORA_STAGE_C_V1;
registerWorkspaceRemoteDraftRoutes(app); // SCANVIORA_C2_DRAFT_V1
registerWorkspaceContractRoutes(app);
await registerWorkspaceEmployerSignatureRoutes(app, STORAGE_ROOT);
registerWorkspaceStorageRoutes(app);
registerWorkspaceEditContextRoutes(app);

/*
 * ---------------------------------------------------------
 * HEALTH
 * ---------------------------------------------------------
 */

/* Cloud Storage: isolated Google Drive OAuth + read-only browser (V2). */
registerGoogleDriveRoutes(app, STORAGE_ROOT);
/**
 * Prisma ORM temporal timestamps are Temporal.Instant / Temporal.PlainDateTime,
 * not JS Date. `new Date(temporalValue)` calls Temporal.valueOf() and throws.
 * Read an explicit epoch value or parse the ISO string instead.
 */
function contractTimeMs(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : 0;
  if (typeof value === "object" && "epochMilliseconds" in value) {
    const epoch = (value as { epochMilliseconds: unknown }).epochMilliseconds;
    if (typeof epoch === "number" && Number.isFinite(epoch)) return epoch;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

registerContractArchiveRoutes(app, STORAGE_ROOT);
registerSavedDocumentEditorRoutes(app);
registerMobileScanRoutes(app);
registerWorkspaceMobileScanRoutes(app);

app.post(
  "/api/contracts",
  async (request, reply) => {
    try {
      const body =
        request.body as {
          personId?: string;
          scanId?: string;
          contractType?: string;
          templateCode?: string;
          templateVersion?: string;
          data?: Record<string, unknown>;
        };

      const personId =
        body.personId?.trim();

      const scanId =
        body.scanId?.trim();

      const rawContractType =
  body.contractType
    ?.trim()
    .toUpperCase();

const contractType =
  rawContractType === "DPC"
    ? "DPČ"
    : rawContractType;

      if (
        !personId ||
        !contractType
      ) {
        return reply
          .status(400)
          .send({
            success: false,
            error:
              "personId and contractType are required.",
          });
      }

      if (
        contractType !== "DPP" &&
        contractType !== "DPČ"
      ) {
        return reply
          .status(400)
          .send({
            success: false,
            error:
              "Unsupported contract type.",
          });
      }

      if (isPersonCascadePurging(personId)) {
        return reply.code(409).send({success:false,error:'Карточка находится в процессе удаления'});
      }

      /*
       * Person must exist.
       */
      const person =
        await db.orm.public.Person
          .where({
            id: personId,
          })
          .first();

      if (!person) {
        return reply
          .status(404)
          .send({
            success: false,
            error:
              "Person not found.",
          });
      }

      if (isPersonTrashed(personId) || isPersonCascadePurging(personId)) {
        return reply.code(409).send({ success: false,
          error: "Клиент находится в корзине. Восстановите карточку перед созданием договора." });
      }

      /*
       * If a Scan is supplied,
       * ensure it belongs to this Person.
       */
      if (scanId) {
        const scan =
          await db.orm.public.Scan
            .where({
              id: scanId,
            })
            .first();

        if (!scan) {
          return reply
            .status(404)
            .send({
              success: false,
              error:
                "Scan not found.",
            });
        }

        if (
          scan.personId !==
          personId
        ) {
          return reply
            .status(400)
            .send({
              success: false,
              error:
                "Scan does not belong to this person.",
            });
        }
      }

      /*
       * Contracts V1B: idempotent creation by person + type + template.
       * Historical duplicates are retained, never deleted. Once a pending
       * unsigned draft exists, reuse that record instead of creating more.
       */
      const canonicalType = (value: string | null | undefined) =>
        (value ?? "").trim().toUpperCase().replace(/^DPC$/, "DPČ");
      const requestedTemplate = canonicalType(body.templateCode ?? contractType);
      const requestedVersion = (body.templateVersion ?? "1").trim() || "1";
      const existingContracts = await db.orm.public.Contract
        .where({ personId })
        .all();
      const reusable = existingContracts
        .filter(item => !isLegacyContractTrashed(item.id))
        .filter((item) =>
          canonicalType(item.contractType) === contractType &&
          canonicalType(item.templateCode ?? item.contractType) === requestedTemplate &&
          String(item.templateVersion ?? "1") === requestedVersion &&
          ["draft", "generated", "pending_signature"].includes(item.status)
        )
        .sort((a, b) => {
          const priority = (status: string) => status === "pending_signature" ? 2 : 1;
          return priority(b.status) - priority(a.status) ||
            contractTimeMs(b.updatedAt) - contractTimeMs(a.updatedAt);
        })[0];
      const mostRecentlyArchived = existingContracts
        .filter((item) =>
          canonicalType(item.contractType) === contractType &&
          canonicalType(item.templateCode ?? item.contractType) === requestedTemplate &&
          String(item.templateVersion ?? "1") === requestedVersion &&
          item.status === "archived"
        )
        .sort((a, b) =>
          contractTimeMs(b.updatedAt) - contractTimeMs(a.updatedAt)
        )[0];
      // Archiving ends the previous cycle. Never resurrect older legacy drafts.
      const reuseAllowed = reusable && (!mostRecentlyArchived ||
        contractTimeMs(reusable.updatedAt) >
        contractTimeMs(mostRecentlyArchived.updatedAt));
      if (reusable && reuseAllowed) {
        return reply.status(200).send({
          success: true,
          reused: true,
          contract: {
            id: reusable.id,
            personId: reusable.personId,
            scanId: reusable.scanId ?? null,
            contractType: reusable.contractType,
            status: reusable.status,
            createdAt: String(reusable.createdAt),
            updatedAt: String(reusable.updatedAt),
          },
        });
      }

      const contract =
        await db.orm.public.Contract.create({
          workspaceId: legacyWorkspaceId(),
          personId,

          scanId:
            scanId || null,

          contractType,

          status:
            "draft",

          templateCode:
            body.templateCode ??
            contractType,

          templateVersion:
            body.templateVersion ??
            "1",

          data:
            JSON.parse(JSON.stringify(body.data ?? null)),

          outputFilePath:
            null,
        });

      return reply
        .status(201)
        .send({
          success: true,

          contract: {
            id:
              contract.id,

            personId:
              contract.personId,

            scanId:
              contract.scanId,

            contractType:
              contract.contractType,

            status:
              contract.status,

            createdAt:
              String(
                contract.createdAt
              ),
          },
        });
    } catch (error) {
      request.log.error(
        error
      );

      const details =
        error instanceof Error
          ? error.message
          : String(error);

      return reply
        .status(500)
        .send({
          success: false,
          error:
            "Failed to create contract.",
          details,
        });
    }
  }
);

app.get(
  "/api/contracts/:contractId",
  async (request, reply) => {
    try {
      const { contractId } =
        request.params as {
          contractId: string;
        };

      if (isLegacyContractTrashed(contractId)) {
        return reply.code(410).send({ success:false, error:'Договор в корзине (7 дней)' });
      }
      const contract =
        await db.orm.public.Contract
          .where({
            id: contractId,
          })
          .first();

      if (!contract) {
        return reply
          .status(404)
          .send({
            success: false,
            error:
              "Contract not found.",
          });
      }

      if (isPersonTrashed(contract.personId) || isPersonCascadePurging(contract.personId)) {
        return reply.code(410).send({ success: false, error: 'Клиент находится в корзине' });
      }

      const person =
        await db.orm.public.Person
          .where({
            id:
              contract.personId,
          })
          .first();

      if (!person) {
        return reply
          .status(404)
          .send({
            success: false,
            error:
              "Person linked to contract was not found.",
          });
      }

      const scan =
        contract.scanId
          ? await db.orm.public.Scan
              .where({
                id:
                  contract.scanId,
              })
              .first()
          : null;

      return {
        success: true,

        contract: {
          id:
            contract.id,

          personId:
            contract.personId,

          scanId:
            contract.scanId ??
            null,

          contractType:
            contract.contractType,

          status:
            contract.status,

          templateCode:
            contract.templateCode ??
            null,

          templateVersion:
            contract.templateVersion ??
            null,

          data:
            contract.data ??
            null,

          outputFilePath:
            contract.outputFilePath ??
            null,

          createdAt:
            String(
              contract.createdAt
            ),

          updatedAt:
            String(
              contract.updatedAt
            ),
        },

        person: {
          id:
            person.id,

          firstName:
            person.firstName,

          lastName:
            person.lastName,

          birthDate:
            person.birthDate
              ? String(
                  person.birthDate
                )
              : null,

          sex:
            person.sex ??
            null,

          nationality:
            person.nationality ??
            null,
        },

        scan:
          scan
            ? {
                id:
                  scan.id,

                fileName:
                  scan.originalFileName,

                mimeType:
                  scan.mimeType ??
                  null,

                createdAt:
                  String(
                    scan.createdAt
                  ),
              }
            : null,
      };
    } catch (error) {
      request.log.error(
        error
      );

      return reply
        .status(500)
        .send({
          success: false,
          error:
            "Failed to load contract.",
        });
    }
  }
);

app.patch(
  "/api/contracts/:contractId/status",
  async (request, reply) => {
    try {
      const { contractId } =
        request.params as {
          contractId: string;
        };

      const body =
        request.body as {
          status?: string;
        };

      const status =
        body.status
          ?.trim()
          .toLowerCase();

      const allowedStatuses = [
        "draft",
        "generated",
        "pending_signature",
        "printed",
        "archived",
      ];

      if (
        !status ||
        !allowedStatuses.includes(
          status
        )
      ) {
        return reply
          .status(400)
          .send({
            success: false,

            error:
              "Invalid contract status.",

            allowedStatuses,
          });
      }

      if (isLegacyContractTrashed(contractId)) {
        return reply.code(410).send({ success:false, error:'Договор в корзине' });
      }
      const existing =
        await db.orm.public.Contract
          .where({
            id: contractId,
          })
          .first();

      if (!existing) {
        return reply
          .status(404)
          .send({
            success: false,
            error:
              "Contract not found.",
          });
      }
      if (isPersonTrashed(existing.personId) || isPersonCascadePurging(existing.personId)) {
        return reply.code(410).send({ success:false, error:'Клиент находится в корзине' });
      }

      const updated =
        await db.orm.public.Contract
          .where({
            id: contractId,
          })
          .update({
            status,
          });

      if (!updated) {
        return reply
          .status(404)
          .send({
            success: false,
            error:
              "Contract not found.",
          });
      }

      return {
        success: true,

        contract: {
          id:
            updated.id,

          personId:
            updated.personId,

          scanId:
            updated.scanId ??
            null,

          contractType:
            updated.contractType,

          status:
            updated.status,

          updatedAt:
            String(
              updated.updatedAt
            ),
        },
      };
    } catch (error) {
      request.log.error(
        error
      );

      return reply
        .status(500)
        .send({
          success: false,
          error:
            "Failed to update contract status.",
        });
    }
  }
);

app.get("/api/db-test", async () => {
  const persons = (await db.orm.public.Person.all())
    .filter(person => !isPersonTrashed(person.id) && !isPersonCascadePurging(person.id));

  return {
    success: true,
    count: persons.length,
    persons,
  };
});

app.get("/api/history", async () => {
  // DOCSCAN_V076 active history
  const archivedDocIds=new Set((await db.orm.public.PersonDocument.all()).filter(d=>d.deletedAt).map(d=>d.id));
  const scans = (await db.orm.public.Scan.all())
    .filter(scan => !scan.deletedAt && !archivedDocIds.has(scan.personDocumentId??'') && !isPersonTrashed(scan.personId) && !isPersonCascadePurging(scan.personId));

  const records =
    await Promise.all(
      scans.map(async (scan) => {
        const person =
          await db.orm.public.Person
            .where({
              id: scan.personId,
            })
            .first();

        const document =
          scan.personDocumentId
            ? await db.orm.public.PersonDocument
                .where({
                  id: scan.personDocumentId,
                })
                .first()
            : null;

        const archivedImagePath =
          await ensureScanImageArchived({
            id:
              scan.id,

            personId:
              scan.personId,

            originalFileName:
              scan.originalFileName,

            mimeType:
              scan.mimeType,

            filePath:
              scan.filePath,
          });

        return {
          personId:
            scan.personId,

          scanId:
            scan.id,

          personDocumentId:
            scan.personDocumentId ?? null,

          firstName:
            person?.firstName ?? "",

          lastName:
            person?.lastName ?? "",

          birthDate:
            person?.birthDate
              ? String(person.birthDate)
              : "",

          sex:
            person?.sex ?? "",

          nationality:
            person?.nationality ?? "",

          documentType:
            document?.documentType ??
            "unknown",

          documentNumber:
            document?.documentNumber ??
            "",

          issueDate:
            document?.issueDate
              ? String(document.issueDate)
              : "",

          validUntil:
            document?.validUntil
              ? String(document.validUntil)
              : "",

          issuingCountry:
            document?.issuingCountry ??
            "",

          mrz:
            document?.mrz ?? "",

          fileName:
            scan.originalFileName,

          fileType:
            scan.mimeType ??
            "unknown",

          createdAt:
            String(scan.createdAt),

          imageAvailable:
            Boolean(
              archivedImagePath
            ),

          imageUrl:
            archivedImagePath
              ? `/api/scans/${scan.id}/image`
              : null,
        };
      })
    );

  records.sort(
    (a, b) =>
      new Date(b.createdAt).getTime() -
      new Date(a.createdAt).getTime()
  );

  return {
    success: true,
    count: records.length,
    records,
  };
});
app.get(
  "/api/person/:personId",
  async (request, reply) => {
    try {
      const { personId } =
        request.params as {
          personId: string;
        };

      if (isPersonTrashed(personId) || isPersonCascadePurging(personId)) {
        return reply.code(410).header("Cache-Control", "no-store")
          .send({ success: false, error: "Карточка перемещена в корзину на 7 дней" });
      }

      const person =
        await db.orm.public.Person.first({
          id: personId,
        });

      if (!person) {
        return reply
          .status(404)
          .send({
            success: false,
            error: "Person not found.",
          });
      }

      // DOCSCAN_V076 active documents
      const allDocuments = await db.orm.public.PersonDocument.where({personId}).all();
      const archivedDocumentIds = new Set(allDocuments.filter(d=>d.deletedAt).map(d=>d.id));
      const documents = allDocuments.filter(d=>!d.deletedAt);

      // DOCSCAN_V076 active scans
      const scans = (await db.orm.public.Scan.where({personId}).all())
        .filter(s=>!s.deletedAt&&!archivedDocumentIds.has(s.personDocumentId??''));

      const contracts =
        await db.orm.public.Contract
          .where({
            personId,
          })
          .all();

      return {
        success: true,

        person: {
          id:
            person.id,

          firstName:
            person.firstName,

          lastName:
            person.lastName,

          birthDate:
            person.birthDate
              ? String(
                  person.birthDate
                )
              : null,

          sex:
            person.sex ??
            null,

          nationality:
            person.nationality ??
            null,

          createdAt:
            String(
              person.createdAt
            ),
        },

        documents:
          documents.map(
            (document) => ({
              id:
                document.id,

              documentType:
                document.documentType,

              documentNumber:
                document.documentNumber,

              issuingCountry:
                document.issuingCountry ??
                null,

              issueDate:
                document.issueDate
                  ? String(
                      document.issueDate
                    )
                  : null,

              validUntil:
                document.validUntil
                  ? String(
                      document.validUntil
                    )
                  : null,

              mrz:
                document.mrz ??
                null,

              createdAt:
                String(
                  document.createdAt
                ),
            })
          ),

        scans:
          (
            await Promise.all(
              scans.map(
                async (
                  scan
                ) => {
                  const archivedImagePath =
                    await ensureScanImageArchived({
                      id:
                        scan.id,

                      personId:
                        scan.personId,

                      originalFileName:
                        scan.originalFileName,

                      mimeType:
                        scan.mimeType,

                      filePath:
                        scan.filePath,
                    });

                  return {
                    id:
                      scan.id,

                    personDocumentId:
                      scan.personDocumentId ??
                      null,

                    fileName:
                      scan.originalFileName,

                    mimeType:
                      scan.mimeType ??
                      null,

                    confidence:
                      scan.ocrConfidence ??
                      null,

                    provider:
                      scan.ocrProvider ??
                      null,

                    createdAt:
                      String(
                        scan.createdAt
                      ),

                    imageAvailable:
                      Boolean(
                        archivedImagePath
                      ),

                    imageUrl:
                      archivedImagePath
                        ? `/api/scans/${scan.id}/image`
                        : null,
                  };
                }
              )
            )
          ).sort(
            (
              a,
              b
            ) =>
              new Date(
                b.createdAt
              ).getTime() -
              new Date(
                a.createdAt
              ).getTime()
          ),

        contractsDeleteBlockCount: contracts.length,
        contracts:
          contracts.filter(c => !isLegacyContractTrashed(c.id)).map(
            (contract) => ({
              id:
                contract.id,

              personId:
                contract.personId,

              scanId:
                contract.scanId ??
                null,

              contractType:
                contract.contractType,

              status:
                contract.status,

              templateCode:
                contract.templateCode ??
                null,

              templateVersion:
                contract.templateVersion ??
                null,

              outputFilePath:
                contract.outputFilePath ??
                null,

              createdAt:
                String(
                  contract.createdAt
                ),

              updatedAt:
                String(
                  contract.updatedAt
                ),
            })
          ),
      };
    } catch (error) {
      request.log.error(
        error
      );

      return reply
        .status(500)
        .send({
          success: false,
          error:
            "Failed to load person.",
        });
    }
  }
);
app.post("/api/confirm-document", async (request, reply) => {
  try {
    const body = request.body as {
      document: {
        documentType: string;
        firstName: string;
        lastName: string;
        birthDate?: string;
        sex?: string;
        nationality?: string;
        documentNumber: string;
        issueDate?: string;
        validUntil?: string;
        issuingCountry?: string;
        mrz?: string;
      };

      file: {
        name: string;
        type?: string;
      };

      ocr?: {
        text?: string;
        confidence?: number;
        provider?: string;
          recognition?: unknown;
          warnings?: string[];
      };
    };

    const d = body.document;

    const existingDocument =
      await db.orm.public.PersonDocument
        .where({
          documentType: d.documentType,
          documentNumber: d.documentNumber,
          issuingCountry: d.issuingCountry || null,
        })
        .first();

   if (existingDocument) {
   if (isPersonTrashed(existingDocument.personId) || isPersonCascadePurging(existingDocument.personId)) {
     return reply.code(409).send({ success:false,
       error:"Документ принадлежит карточке в корзине. Сначала восстановите её." });
   }
   const scan =
    await db.orm.public.Scan.create({
      workspaceId:
        legacyWorkspaceId(),

      personId:
        existingDocument.personId,

      personDocumentId:
        existingDocument.id,

      originalFileName:
        body.file.name,

      mimeType:
        body.file.type || null,

      filePath:
        null,

      rawOcrText:
        body.ocr?.text || null,

      ocrConfidence:
        body.ocr?.confidence ?? null,

      extractedData: JSON.parse(JSON.stringify({ ...d, aiRecognition: body.ocr?.recognition ?? null, recognitionWarnings: body.ocr?.warnings ?? [] })),

      ocrProvider:
        body.ocr?.provider ||
        "gemini",
    });

  const storedImagePath =
    await persistStagedScanImage(
      existingDocument.personId,
      scan.id,
      body.file.name,
      body.file.type || null
    );

  return reply.send({
    success: true,

    existing: true,

    personId:
      existingDocument.personId,

    personDocumentId:
      existingDocument.id,

    scanId:
      scan.id,

    imageStored:
      Boolean(
        storedImagePath
      ),

    imageUrl:
      storedImagePath
        ? `/api/scans/${scan.id}/image`
        : null,
  });
}

    const saved = await db.transaction(
      async (tx) => {
        const person =
          await tx.orm.public.Person.create({
            workspaceId: legacyWorkspaceId(),
            firstName: d.firstName,
            lastName: d.lastName,

           birthDate: d.birthDate
                ? Temporal.PlainDate.from(d.birthDate)
                : null,

            sex: d.sex || null,
            nationality:
              d.nationality || null,
          });

        const personDocument =
          await tx.orm.public.PersonDocument.create({
            workspaceId: legacyWorkspaceId(),
            personId: person.id,

            documentType:
              d.documentType,

            documentNumber:
              d.documentNumber,

            issuingCountry:
              d.issuingCountry || null,

            issueDate: d.issueDate
                ? Temporal.PlainDate.from(d.issueDate)
                : null,

            validUntil: d.validUntil
                ? Temporal.PlainDate.from(d.validUntil)
                : null,

            mrz: d.mrz || null,
          });

        const scan =
          await tx.orm.public.Scan.create({
            workspaceId: legacyWorkspaceId(),
            personId: person.id,

            personDocumentId:
              personDocument.id,

            originalFileName:
              body.file.name,

            mimeType:
              body.file.type || null,

            filePath: null,

            rawOcrText:
              body.ocr?.text || null,

            ocrConfidence:
              body.ocr?.confidence ?? null,

            extractedData: JSON.parse(JSON.stringify({ ...d, aiRecognition: body.ocr?.recognition ?? null, recognitionWarnings: body.ocr?.warnings ?? [] })),

            ocrProvider:
              body.ocr?.provider || "gemini",
          });

        return {
          person,
          personDocument,
          scan,
        };
      }
    );

    const storedImagePath =
      await persistStagedScanImage(
        saved.person.id,
        saved.scan.id,
        body.file.name,
        body.file.type || null
      );

    return reply.send({
      success: true,

      existing: false,

      personId:
        saved.person.id,

      personDocumentId:
        saved.personDocument.id,

      scanId:
        saved.scan.id,

      imageStored:
        Boolean(
          storedImagePath
        ),

      imageUrl:
        storedImagePath
          ? `/api/scans/${saved.scan.id}/image`
          : null,
    });
  } catch (error) {
    request.log.error(error);

    return reply
      .status(500)
      .send({
        success: false,
        error:
          "Failed to save confirmed document.",
      });
  }
});

app.get(
  "/api/debug/storage",
  async () => {
    return {
      success: true,

      cwd:
        process.cwd(),

      serverDir:
        SERVER_DIR,

      storageRoot:
        STORAGE_ROOT,

      paths: {
        archive:
          SCAN_ARCHIVE_DIR,

        scans:
          SCAN_STORAGE_DIR,

        ocrPending:
          OCR_PENDING_STORAGE_DIR,

        ocrByName:
          OCR_BY_NAME_STORAGE_DIR,
      },

      status: {
        archive:
          await directoryStatus(
            SCAN_ARCHIVE_DIR
          ),

        scans:
          await directoryStatus(
            SCAN_STORAGE_DIR
          ),

        ocrPending:
          await directoryStatus(
            OCR_PENDING_STORAGE_DIR
          ),

        ocrByName:
          await directoryStatus(
            OCR_BY_NAME_STORAGE_DIR
          ),
      },
    };
  }
);

registerHealthRoutes(app, STORAGE_ROOT);

/*
 * ---------------------------------------------------------
 * OCR
 * ---------------------------------------------------------
 */

app.post(
  "/api/workplace-handoff",
  async (request, reply) => {

    const body = request.body as {
      personId?: string;
      personDocumentId?: string;
      scanId?: string;
    };

    if (
      !body.personId ||
      !body.personDocumentId ||
      !body.scanId
    ) {
      return reply
        .code(400)
        .send({
          success: false,
          error:
            "personId, personDocumentId and scanId are required.",
        });
    }

    pendingWorkplaceHandoff = {
      id: randomUUID(),

      personId:
        body.personId,

      personDocumentId:
        body.personDocumentId,

      scanId:
        body.scanId,

      createdAt:
        new Date().toISOString(),
    };

    return {
      success: true,
      handoff:
        pendingWorkplaceHandoff,
    };
  }
);

app.get(
  "/api/workplace-handoff",
  async () => {

    return {
      success: true,
      handoff:
        pendingWorkplaceHandoff,
    };
  }
);

app.delete(
  "/api/workplace-handoff",
  async () => {

    pendingWorkplaceHandoff = null;

    return {
      success: true,
    };
  }
);


// LOCAL_AI_V06_OCR_ROUTE
app.post(
  "/api/ocr",
  async (request, reply) => {
    const part = await request.file();
    if (!part) return reply.code(400).send({error: 'No file uploaded.'});
    if (!['image/jpeg','image/png','image/webp'].includes(part.mimetype))
      return reply.code(415).send({error: 'Unsupported file type.'});
    // The legacy multipart plugin already limits body sizes; check again here.
    let buffer: Buffer;
    try {buffer = await part.toBuffer();}
    catch {return reply.code(413).send({error:'File exceeds upload limit.'});}
    if (!buffer.length || buffer.length > 15*1024*1024)
      return reply.code(413).send({error:'Image exceeds 15 MB.'});
    try {
      const query=request.query as {documentType?: string};
      const local=await recognizeForDocScan(buffer,query.documentType??'unknown');
      // CRITICAL: single-scan original image staging is preserved unchanged.
      // /api/confirm-document binds this image to the Scan and Person archive.
      await stageOcrImage(part.filename,part.mimetype,buffer);
      return {
        success:true,
        documentType:local.detectedType,
        file:{name:part.filename,type:part.mimetype,size:buffer.length},
        ocr:local.legacyOcr,
        extracted:local.extracted,
        extractionWarnings:local.warnings,
        mrzFormat:null,
        localRecognition:local.fullJson,
      };
    } catch(error) {
      // Never log documents, recognition JSON, or passport numbers.
      if (error instanceof GeminiConfigurationError
          && error.code === 'GEMINI_DOCUMENT_PROCESSING_DISABLED') {
        const decision = resolveGeminiDocumentProcessing(process.env);
        return reply.code(503).send({
          error: 'GEMINI_DOCUMENT_PROCESSING_DISABLED',
          code: 'GEMINI_DOCUMENT_PROCESSING_DISABLED',
          message: error.reason ?? geminiDocumentProcessingUnavailableReason(decision),
          reason: decision.reason,
          requiredConfiguration: [...GEMINI_REQUIRED_RELEASE_CONFIGURATION],
        });
      }
      const reason=error instanceof Error ? error.message : 'Unknown local AI error';
      request.log.warn({reason:reason.slice(0,110)},'Local OCR failed');
      return reply.code(502).send({error:'LOCAL_OCR_FAILED',details:reason.slice(0,130)});
    }
  }
);

/*
 * ---------------------------------------------------------
 * GRACEFUL SHUTDOWN
 * ---------------------------------------------------------
 */

const shutdown =
  async () => {
    console.log(
      "Stopping DOC SCAN API..."
    );

    try {
      await app.close();
    } catch (error) {
      console.error(
        "Shutdown error:",
        error
      );
    }

    process.exit(0);
  };

process.on(
  "SIGINT",
  shutdown
);

process.on(
  "SIGTERM",
  shutdown
);

/*
 * ---------------------------------------------------------
 * START SERVER
 * ---------------------------------------------------------
 */

try {
  await ensureStorageDirectories();
  await registerPersonTrashRoutes(app, STORAGE_ROOT);
  await registerLegacyContractTrashRoutes(app, STORAGE_ROOT);
  await registerCascadeDeletionRoutes(app, STORAGE_ROOT);
  await registerRemoteSigningRoutes(app, STORAGE_ROOT);
  await registerEmployerSignatureRoutes(app, STORAGE_ROOT);
  await registerBatchImportRoutes(app, STORAGE_ROOT);
  registerDossierRoutes(app, (id) => isPersonTrashed(id) || isPersonCascadePurging(id));

  console.log("");
  console.log(
    "[DOC_SCAN_STORAGE] Storage initialized"
  );
  console.log(
    `[DOC_SCAN_STORAGE] serverDir=${SERVER_DIR}`
  );
  console.log(
    `[DOC_SCAN_STORAGE] storageRoot=${STORAGE_ROOT}`
  );
  console.log(
    `[DOC_SCAN_STORAGE] archive=${SCAN_ARCHIVE_DIR}`
  );
  console.log("");
    await registerContractTemplateStudioRoutes(app);
    await registerAresCompanyRoutes(app);
    console.log(
  "[ARES CHECK] Route registered:",
  app.hasRoute({
    method: "GET",
    url: "/api/ares/search"
  })
);
    // DOCSCAN_V076 register document trash BEFORE listening
  registerDocumentTrashRoutes(app);
  registerHppContractRoutes(app);
    await app.listen({
    port: PORT,

    host: API_HOST,
  });

  console.log("");
  console.log(
    "DOC SCAN API running:"
  );

  console.log(
    `http://${API_HOST}:${PORT}`
  );

  console.log("");
} catch (error) {
  app.log.error(
    error
  );

  process.exit(1);
}
