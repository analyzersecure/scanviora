/** Scanviora Gemini OCR bridge.
 * Converts the checked, normalized Gemini result to the legacy
 * Review/Confirm document DTO. No database writes. The caller MUST archive
 * the source bytes via the existing stageOcrImage->confirm-document path.
 */
import { recognizeDocumentWithGemini } from './geminiOcrCore';
import { toLegacyOcrResult } from './legacyOcrMapper';

export async function recognizeForDocScan(image: Buffer, requested: string) {
  const vision = await recognizeDocumentWithGemini(image);
  return toLegacyOcrResult(vision, requested);
}
