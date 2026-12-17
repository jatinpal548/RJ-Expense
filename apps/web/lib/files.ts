'use client';
import { MAX_PROOF_BYTES } from './config';

export type ProofMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

/** A proof file prepared on the device. The blob is kept in IndexedDB while an entry waits to sync. */
export interface LocalProof {
  id: string;
  blob: Blob;
  mime: ProofMime;
  size: number;
  sha256: string; // hash of the original file, used for repeated-image warnings
  ext: 'jpg' | 'pdf';
}

export class ProofError extends Error {}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const isWebp = (b: Uint8Array) => b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;

export const uuid = () => crypto.randomUUID();

/**
 * Checks the real file type (magic bytes), re-encodes images to JPEG ≤2000 px (keeps printed text legible
 * and drops EXIF/location metadata) and returns a blob ready to upload or queue.
 */
export async function prepareProof(file: Blob): Promise<LocalProof> {
  const original = new Uint8Array(await file.arrayBuffer());
  if (!original.byteLength) throw new ProofError('errors.upload_failed');
  const sha256 = hex(await crypto.subtle.digest('SHA-256', original));
  const id = uuid();
  if (isPdf(original)) {
    if (original.byteLength > MAX_PROOF_BYTES) throw new ProofError('expense.proofTooBig');
    return { id, blob: new Blob([original], { type: 'application/pdf' }), mime: 'application/pdf', size: original.byteLength, sha256, ext: 'pdf' };
  }
  if (!(isJpeg(original) || isPng(original) || isWebp(original))) throw new ProofError('expense.proofType');
  const bitmap = await createImageBitmap(new Blob([original]));
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ProofError('errors.upload_failed');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.72));
  if (!blob) throw new ProofError('errors.upload_failed');
  if (blob.size > MAX_PROOF_BYTES) throw new ProofError('expense.proofTooBig');
  return { id, blob, mime: 'image/jpeg', size: blob.size, sha256, ext: 'jpg' };
}
