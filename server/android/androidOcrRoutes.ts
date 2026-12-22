import type { FastifyInstance } from 'fastify';
import { GeminiApiError, GeminiConfigurationError } from '../ai/geminiProvider';
import {
  GEMINI_REQUIRED_RELEASE_CONFIGURATION,
  geminiDocumentProcessingUnavailableReason,
  resolveGeminiDocumentProcessing,
} from '../compliance/featureReleaseGates';
import { recognizeGeminiDocumentImage } from '../local-ai/geminiOcrCore';

const MAX_BYTES = 8 * 1024 * 1024;
const LOOPBACK_ADDRESSES = new Set([
  '127.0.0.1',
  '::1',
  '::ffff:127.0.0.1',
]);

/**
 * Local USB bridge used by the Android scanner through `adb reverse`.
 * It shares the exact Gemini implementation and response contract used by /new.
 * Authentication is intentionally not added to this loopback-only route because
 * the Android app has no browser cookie; production must keep the API on loopback.
 */
type StageImage = (
  fileName: string,
  mimeType: string,
  image: Buffer
) => Promise<unknown>;

export function registerAndroidOcrRoutes(
  app: FastifyInstance,
  stageImage: StageImage
): void {
  app.post('/api/android/ocr/recognize', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!LOOPBACK_ADDRESSES.has(request.ip)) {
      return reply.code(403).send({ success: false, code: 'LOOPBACK_REQUIRED' });
    }
    if (!request.isMultipart()) {
      return reply.code(415).send({ success: false, code: 'MULTIPART_REQUIRED' });
    }
    try {
      const part = await request.file({
        limits: { files: 1, fileSize: MAX_BYTES },
      });
      if (!part || !['document', 'file'].includes(part.fieldname)) {
        return reply.code(400).send({ success: false, code: 'DOCUMENT_REQUIRED' });
      }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(part.mimetype)) {
        return reply.code(415).send({ success: false, code: 'UNSUPPORTED_IMAGE' });
      }
      const image = await part.toBuffer();
      if (image.length < 16 || image.length > MAX_BYTES || part.file.truncated) {
        return reply.code(413).send({
          success: false,
          code: 'IMAGE_TOO_LARGE_OR_INVALID',
        });
      }
      return reply.code(200).send(await recognizeGeminiDocumentImage(image, {
        workspaceId: process.env.SCANVIORA_ANDROID_WORKSPACE_ID?.trim()
          || process.env.SCANVIORA_LEGACY_WORKSPACE_ID?.trim(),
      }));
    } catch (error) {
      if (error instanceof GeminiApiError) {
        return reply
          .code(error.status === 429 ? 429 : 502)
          .send({
            success: false,
            code: error.category === 'RATE_LIMIT'
              ? 'GEMINI_RATE_LIMIT'
              : error.category === 'BUDGET' ? 'GEMINI_BUDGET' : 'GEMINI_UNAVAILABLE',
          });
      }
      if (error instanceof GeminiConfigurationError
          && error.code === 'GEMINI_DOCUMENT_PROCESSING_DISABLED') {
        const decision = resolveGeminiDocumentProcessing(process.env);
        return reply.code(503).send({
          success: false,
          code: 'GEMINI_DOCUMENT_PROCESSING_DISABLED',
          message: error.reason ?? geminiDocumentProcessingUnavailableReason(decision),
          reason: decision.reason,
          requiredConfiguration: [...GEMINI_REQUIRED_RELEASE_CONFIGURATION],
        });
      }
      const message = error instanceof Error ? error.message : '';
      if (/too large|file size|limitinputpixels/i.test(message)) {
        return reply.code(413).send({ success: false, code: 'IMAGE_TOO_LARGE' });
      }
      request.log.warn('Android Gemini OCR failed');
      return reply.code(502).send({
        success: false,
        code: 'ANDROID_GEMINI_OCR_FAILED',
      });
    }
  });

  app.post('/api/android/final-image', async (request, reply) => {
    if (!LOOPBACK_ADDRESSES.has(request.ip)) {
      return reply.code(403).send({ success: false, code: 'LOOPBACK_REQUIRED' });
    }
    if (!request.isMultipart()) {
      return reply.code(415).send({ success: false, code: 'MULTIPART_REQUIRED' });
    }
    try {
      const part = await request.file({
        limits: { files: 1, fileSize: MAX_BYTES },
      });
      if (!part || !['document', 'file'].includes(part.fieldname)) {
        return reply.code(400).send({ success: false, code: 'DOCUMENT_REQUIRED' });
      }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(part.mimetype)) {
        return reply.code(415).send({ success: false, code: 'UNSUPPORTED_IMAGE' });
      }
      const image = await part.toBuffer();
      if (image.length < 16 || image.length > MAX_BYTES || part.file.truncated) {
        return reply.code(413).send({
          success: false,
          code: 'IMAGE_TOO_LARGE_OR_INVALID',
        });
      }
      await stageImage(part.filename, part.mimetype, image);
      return reply.code(200).send({
        success: true,
        name: part.filename,
        type: part.mimetype,
        bytes: image.length,
      });
    } catch {
      request.log.warn('Android final image staging failed');
      return reply.code(500).send({
        success: false,
        code: 'FINAL_IMAGE_STAGING_FAILED',
      });
    }
  });
}
