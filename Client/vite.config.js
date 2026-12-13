import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:5000', changeOrigin: true, ws: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    cssCodeSplit: true,
    // The only chunk over the 500 kB default is the Excel library, loaded on demand by staff pages that export
    // spreadsheets; guests never download it.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Build helpers (Vite's preload helper, CommonJS interop) get their own tiny chunk; otherwise Rollup can
          // put them inside a library chunk (it chose jspdf) and every page would download that library.
          if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) return 'helpers';
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('recharts') || id.includes('d3-')) return 'charts';
          if (id.includes('xlsx')) return 'xlsx';
          if (id.includes('jspdf')) return 'jspdf';
          if (id.includes('socket.io')) return 'socket';
          if (id.includes('@tanstack')) return 'query';
          if (id.includes('react-router')) return 'router';
          if (id.includes('react-dom') || id.includes('/react/') || id.endsWith('\\react\\index.js')) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
