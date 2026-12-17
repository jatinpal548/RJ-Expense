import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Crypto from 'expo-crypto';
import { MAX_PROOF_BYTES } from './config';

export type ProofMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

export interface LocalProof {
  id: string;
  uri: string; // app-private copy
  mime: ProofMime;
  size: number;
  sha256: string; // hash of the original picked file, used for repeated-image warnings
  ext: 'jpg' | 'pdf';
}

export class ProofError extends Error {}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

function proofDir(userId: string): Directory {
  const root = new Directory(Paths.document, 'proofs');
  if (!root.exists) root.create();
  const dir = new Directory(root, userId);
  if (!dir.exists) dir.create();
  return dir;
}

const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF
const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const isWebp = (b: Uint8Array) => b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;

/**
 * Validates the actual file type, re-encodes images (which strips EXIF/location metadata and
 * keeps text legible at up to 2000 px), and copies the result into app-private storage.
 */
export async function prepareProof(userId: string, sourceUri: string): Promise<LocalProof> {
  const src = new File(sourceUri);
  const original = await src.bytes();
  if (original.byteLength === 0) throw new ProofError('errors.upload_failed');
  const sha256 = hex(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, original));
  const id = Crypto.randomUUID();
  const dir = proofDir(userId);

  if (isPdf(original)) {
    if (original.byteLength > MAX_PROOF_BYTES) throw new ProofError('expense.proofTooBig');
    const dest = new File(dir, `${id}.pdf`);
    dest.create({ overwrite: true });
    await dest.write(original);
    return { id, uri: dest.uri, mime: 'application/pdf', size: dest.size, sha256, ext: 'pdf' };
  }
  if (!(isJpeg(original) || isPng(original) || isWebp(original))) throw new ProofError('expense.proofType');

  const ctx = ImageManipulator.manipulate(sourceUri);
  const probe = await ctx.renderAsync();
  if (probe.width > 2000) ctx.resize({ width: 2000, height: null });
  const rendered = await ctx.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.72 });
  const tmp = new File(saved.uri);
  const dest = new File(dir, `${id}.jpg`);
  if (dest.exists) dest.delete();
  await tmp.copy(dest);
  try { tmp.delete(); } catch { /* cache cleanup is best-effort */ }
  if (dest.size > MAX_PROOF_BYTES) { dest.delete(); throw new ProofError('expense.proofTooBig'); }
  return { id, uri: dest.uri, mime: 'image/jpeg', size: dest.size, sha256, ext: 'jpg' };
}

export function deleteLocalProof(p: { uri: string }) {
  try { const f = new File(p.uri); if (f.exists) f.delete(); } catch { /* ignore */ }
}

export function purgeUserFiles(userId: string) {
  try { const d = new Directory(Paths.document, 'proofs', userId); if (d.exists) d.delete(); } catch { /* ignore */ }
}

export async function readBytes(uri: string): Promise<Uint8Array> {
  return new File(uri).bytes();
}
