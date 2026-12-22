import { defineConfig } from 'vitest/config'
import pyodideAssets from 'crypto-lab-hidden-bit/vite-pyodide';
import pythonKit from 'crypto-lab-hidden-bit/vite-python-kit';

export default defineConfig({
  worker: { format: 'es' as const },
  plugins: [
    pyodideAssets(),
    pythonKit({ directory: 'python', fileName: 'proof-tally-python-kit.zip', prefix: 'proof-tally-python-kit' }),
  ],
  base: '/crypto-lab-proof-tally/',
  build: { target: 'es2022' },
  test: {
    include: ['src/**/*.test.ts'],
  },
})