import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import { chunkBudget } from './chunk-budget'

export default defineConfig({
  // chunkBudget fails the build when a JavaScript file passes 500 kB (AC-002-67).
  plugins: [react(), tailwindcss(), chunkBudget()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: { proxy: { '/api': 'http://localhost:8080' } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // The Playwright suite in e2e/ runs with `npm run e2e`, never under Vitest.
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
