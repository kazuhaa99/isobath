import { chmodSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

/*
 * В пакете node-pty у этой программы нет права на запуск, а его установочный скрипт отключён в .npmrc.
 * Без права терминал на Mac не откроется. В установщик файл попадает с теми же правами.
 */
if (process.platform === 'darwin') {
  for (const arch of ['arm64', 'x64']) chmodSync(`node_modules/node-pty/prebuilds/darwin-${arch}/spawn-helper`, 0o755);
}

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
