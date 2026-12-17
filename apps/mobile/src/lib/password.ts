import * as Crypto from 'expo-crypto';

/** 10-character temporary password from an unambiguous alphabet (no 0/O, 1/l). */
export function generatePassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = Crypto.getRandomBytes(10);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}
