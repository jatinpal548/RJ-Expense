import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Strict CSP for production builds (dev server needs inline HMR preamble, so it is build-only). */
const csp = (supabaseUrl: string): Plugin => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml(html) {
    const origin = (() => { try { const u = new URL(supabaseUrl); return `${u.origin} ${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.host}`; } catch { return ''; } })();
    const policy = `default-src 'self'; connect-src 'self' ${origin}; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`;
    return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
  },
});

export default defineConfig(({ mode }) => ({
  plugins: [react(), csp(loadEnv(mode, process.cwd(), '').VITE_SUPABASE_URL ?? '')],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: { sourcemap: false },
}));
