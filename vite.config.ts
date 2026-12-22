import { defineConfig, configDefaults } from 'vitest/config';
import pyodideAssets from 'crypto-lab-hidden-bit/vite-pyodide';
import pythonKit from 'crypto-lab-hidden-bit/vite-python-kit';

// base must match the GitHub Pages project subpath: https://<user>.github.io/crypto-lab-puf-gate/
export default defineConfig({
  worker: { format: 'es' as const },
  plugins: [
    pyodideAssets(),
    pythonKit({ directory: 'python', fileName: 'puf-gate-python-kit.zip', prefix: 'puf-gate-python-kit' }),
  ],
  base: '/crypto-lab-puf-gate/',
  // The shared Python Challenge panel is built for ES2022 or newer.
  build: { target: 'es2022' },
  test: {
    // Colocated unit tests only; keep Playwright specs in e2e/ out of the Vitest run.
    include: ['src/**/*.test.ts'],
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
