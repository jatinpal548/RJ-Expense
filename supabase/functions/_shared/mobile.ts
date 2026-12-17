// Mirrors packages/shared/src/schemas.ts (Edge Functions cannot import the npm workspace).
export function normalizeIndianMobile(input: unknown): string | null {
  const digits = String(input ?? '').replace(/[^\d]/g, '');
  const ten = digits.length === 10 ? digits : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : null;
  return ten && /^[6-9]\d{9}$/.test(ten) ? `+91${ten}` : null;
}
export const isStrongPassword = (p: string) => p.length >= 8 && p.length <= 72 && /[A-Za-z]/.test(p) && /\d/.test(p);
export const authEmailForMobile = (e164: string) => `${e164.replace(/\D/g, '')}@phone.rjps.invalid`;
