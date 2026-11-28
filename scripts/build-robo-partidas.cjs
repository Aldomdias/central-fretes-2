// Gera scripts/robo-partidas/robo-core.mjs: a importacao SAP da Central (mesmo codigo da tela) empacotada
// para o robo de partidas rodar no PC com Node, sem npm install. Rode `npm run build:robo-partidas` quando
// mudar src/services/importacaoSapCore.js ou algo que ele importa, e commite o arquivo gerado.
const path = require('path');
const esbuild = require(path.resolve('node_modules/esbuild'));
esbuild.build({
  entryPoints: ['scripts/robo-partidas/nucleo.js'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  outfile: 'scripts/robo-partidas/robo-core.mjs',
  define: {
    'import.meta.env.VITE_SUPABASE_URL': 'process.env.SUPABASE_URL',
    'import.meta.env.VITE_SUPABASE_ANON_KEY': 'process.env.SUPABASE_ANON_KEY',
    'import.meta.env': '{}',
  },
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
}).then(() => console.log('scripts/robo-partidas/robo-core.mjs gerado')).catch((e) => { console.error(e.message); process.exit(1); });
