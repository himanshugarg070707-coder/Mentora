import { build } from 'vite';

const outDir = 'dist/lesson-tools';

await build({
  configFile: false,
  build: {
    outDir,
    license: { fileName: 'render-license.md' },
    lib: {
      entry: {
        diagrams: 'lib/diagram-output.js', highlight: 'lib/code-highlighter.js', render: 'templates/lesson/tools/render.mjs',
        accounts: 'lib/accounts.js',
      },
      formats: ['es'],
      fileName: (_format, name) => name + '.mjs',
    },
    rolldownOptions: { external: [/^node:/], output: { chunkFileNames: '[name]-[hash].mjs' } },
    target: 'node22',
    chunkSizeWarningLimit: 1500,
  },
});

await build({
  configFile: false,
  build: {
    outDir,
    emptyOutDir: false,
    license: { fileName: 'plot-license.md' },
    lib: { entry: 'templates/lesson/tools/plot.mjs', name: 'Plot', formats: ['iife'], fileName: () => 'plot.js' },
  },
});
