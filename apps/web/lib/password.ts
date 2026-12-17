/** 10-character temporary password from an unambiguous alphabet, always with letters and digits. */
export function generatePassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    const p = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    if (/[A-Za-z]/.test(p) && /\d/.test(p)) return p;
  }
}

/** Share text for a new / reset account (Android share sheet → WhatsApp, SMS…). Never logged or stored. */
export async function shareCredentials(text: string): Promise<'shared' | 'copied'> {
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
  if (nav.share) {
    try { await nav.share({ title: 'RJ Expense login', text }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'shared'; }
  }
  await navigator.clipboard.writeText(text);
  return 'copied';
}
