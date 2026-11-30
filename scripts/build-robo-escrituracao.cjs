// Gera scripts/robo-escrituracao/robo-core.mjs (leitor de xlsx + partidaDoRobo da Central) para o robo rodar
// no PC com Node, sem npm install. Rode `npm run build:robo-escrituracao` se mudar src/utils/lancamentosCteSap.js
// e commite o arquivo gerado.
const path = require('path');
const esbuild = require(path.resolve('node_modules/esbuild'));
esbuild.build({
  entryPoints: ['scripts/robo-escrituracao/nucleo.js'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  outfile: 'scripts/robo-escrituracao/robo-core.mjs',
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
}).then(() => console.log('scripts/robo-escrituracao/robo-core.mjs gerado')).catch((e) => { console.error(e.message); process.exit(1); });
