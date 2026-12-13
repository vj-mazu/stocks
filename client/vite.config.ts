import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [react()],
    server: {
        port: 3000,
        open: true,
        proxy: {
            // API_TARGET lets tests point the web app at a server running on a test database
            '/api': {
                target: process.env.API_TARGET || 'http://localhost:5000',
                changeOrigin: true,
            },
            '/uploads': {
                target: process.env.API_TARGET || 'http://localhost:5000',
                changeOrigin: true,
            }
        }
    },
    build: {
        outDir: 'build',
        sourcemap: false,
        rollupOptions: {
            output: {
                manualChunks: {
                    vendor: ['react', 'react-dom', 'react-router-dom'],
                    ui: ['styled-components', 'axios'],
                }
            }
        },
        chunkSizeWarningLimit: 1000,
    },
    resolve: {
        alias: {
            '@': '/src',
        }
    }
});
