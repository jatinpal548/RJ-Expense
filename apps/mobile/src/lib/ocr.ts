import { parsePaymentScreenshot, parseReceipt, type PaymentOcrResult } from '@rjps/shared';
import { isTextRecognitionAvailable, recognizeText } from '../../modules/rjps-text-recognition';

export const ocrAvailable = isTextRecognitionAvailable;

export async function readPaymentScreenshot(uri: string): Promise<PaymentOcrResult> {
  const r = await recognizeText(uri);
  return parsePaymentScreenshot(r.lines.map((l) => ({ text: l.text, height: l.height, top: l.top })));
}

export async function readReceipt(uri: string) {
  const r = await recognizeText(uri);
  return parseReceipt(r.lines.map((l) => ({ text: l.text, height: l.height, top: l.top })));
}
