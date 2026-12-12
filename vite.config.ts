// vite.config.ts
import { defineConfig } from 'vite';
import path from 'path';

export default defineConfig({
  build: {
    lib: {
      entry: { palka: path.resolve(__dirname, 'src/index.ts'), events: path.resolve(__dirname, 'src/core/events.ts') },
      name: 'palka',
      formats: ['es'],
      fileName: (format, entry) => entry === 'events' ? 'events.mjs' : `palka.${format}.js`,
    },
    rollupOptions: {
      // Make sure to externalize dependencies that shouldn't be bundled
      external: [],
      output: {
        // Provide global variables for externalized dependencies
        globals: {},
      },
    },
  },
});
