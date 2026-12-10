import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';

const rootDir =
  import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => {
  const envPath = path.resolve(rootDir, '.env');
  if (
    (process.env.VITE_SUPABASE_URL ?? '').includes('lolaqjjckycrofrrclau') &&
    fs.existsSync(envPath)
  ) {
    const parsed = dotenv.parse(fs.readFileSync(envPath));
    if (
      parsed.VITE_SUPABASE_URL &&
      !parsed.VITE_SUPABASE_URL.includes('lolaqjjckycrofrrclau')
    ) {
      process.env.VITE_SUPABASE_URL = parsed.VITE_SUPABASE_URL;
      process.env.VITE_SUPABASE_ANON_KEY = parsed.VITE_SUPABASE_ANON_KEY ?? '';
      if (parsed.VITE_SUPABASE_PUBLISHABLE_KEY) {
        process.env.VITE_SUPABASE_PUBLISHABLE_KEY =
          parsed.VITE_SUPABASE_PUBLISHABLE_KEY;
      } else {
        delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
      }
    }
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    build: {
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id: string): string | undefined {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('@supabase')) return 'supabase-vendor';
            if (id.includes('lucide-react')) return 'icons-vendor';
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('react-router')
            ) {
              return 'react-vendor';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
