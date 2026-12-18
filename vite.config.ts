import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(() => {
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: ['entreprise.amsquare.xyz', 'enterprise.amsquare.xyz', 'localhost']
    },
    preview: {
      port: 4173,
      host: '0.0.0.0',
      allowedHosts: ['entreprise.amsquare.xyz', 'enterprise.amsquare.xyz', 'localhost']
    },
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    }
  };
});
