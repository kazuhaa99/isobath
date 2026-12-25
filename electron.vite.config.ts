import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {},
  /* Окно работает в песочнице, а там preload обязан быть одним файлом CommonJS. */
  preload: {
    build: {
      rolldownOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } },
    },
  },
  renderer: {
    plugins: [react()],
    build: { assetsInlineLimit: 0, minify: true },
  },
});
