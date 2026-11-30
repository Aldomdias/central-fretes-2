// Entrada do pacote scripts/robo-partidas/robo-core.mjs (gerado por scripts/build-robo-partidas.cjs):
// a MESMA importacao da tela (src/services/importacaoSapCore.js) + o que o robo precisa para rodar no PC.
export { importarRelatorioSap } from '../../src/services/importacaoSapCore.js';
export { carregarPlataformaAuditoria } from '../../src/services/auditoriaFretesService.js';
export { getSupabaseClient } from '../../src/lib/supabaseClient.js';
export { pareceRelatorioFbl1n } from '../../src/utils/sapFbl1n.js';
export { read as lerPlanilha, utils as utilsPlanilha } from 'xlsx';
