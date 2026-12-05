/**
 * Mapa operacional, curado e somente leitura, das fontes que a ADA pode usar.
 * Nao e um espelho de todo o schema: so entram fontes com finalidade conhecida.
 */
export const MAPA_SUPABASE_ADA = {
  FATURAS: {
    finalidade: 'Situacao, valores, vencimento, pagamento e historico das faturas.',
    tabelas: ['faturas', 'fatura_detalhes', 'auditoria_fatura_historico', 'financeiro_pagamentos', 'fatura_boleto_controle'],
    ligacoes: ['faturas.id = fatura_detalhes.fatura_id', 'faturas.id = auditoria_fatura_historico.fatura_id', 'faturas.id = financeiro_pagamentos.fatura_id'],
  },
  AUDITORIA_CTE: {
    finalidade: 'Resultado do calculo, divergencias, jornada e situacao de cada CT-e.',
    tabelas: ['auditoria_cte_resultados', 'fatura_cte_divergencias', 'fatura_cte_retiradas', 'cte_aguardando_nova_fatura', 'realizado_local_ctes'],
    ligacoes: ['fatura_detalhes.chave_cte = auditoria_cte_resultados.chave_cte', 'fatura_detalhes.chave_cte = realizado_local_ctes.chave_cte'],
  },
  TABELAS_FRETE: {
    finalidade: 'Cadastro vigente usado para simular e auditar fretes.',
    tabelas: ['transportadoras', 'origens', 'rotas', 'cotacoes', 'generalidades', 'reajustes_controle', 'origem_equivalencias'],
    ligacoes: ['transportadoras.id = origens.transportadora_id', 'origens.id = rotas.origem_id', 'origens.id = cotacoes.origem_id', 'origens.id = generalidades.origem_id'],
  },
  SAP_FINANCEIRO: {
    finalidade: 'Lancamentos, partidas, compensacoes e pagamentos vindos do SAP.',
    tabelas: ['ctes_lancamentos_sap', 'financeiro_pagamentos'],
    ligacoes: ['fatura_detalhes.chave_cte = ctes_lancamentos_sap.chave', 'faturas.id = financeiro_pagamentos.fatura_id'],
  },
  PROVISAO: {
    finalidade: 'Snapshots e itens da provisao de CT-es.',
    tabelas: ['provisao_ctes_snapshots', 'provisao_ctes_snapshot_itens'],
    ligacoes: ['provisao_ctes_snapshots.id = provisao_ctes_snapshot_itens.snapshot_id'],
  },
  OPERACAO: {
    finalidade: 'Lotacao, autorizacoes, entregas, tracking e registros de importacao.',
    tabelas: ['lotacao_cargas', 'transporte_autorizacoes', 'entrega_pendencias', 'tracking_rows', 'importacoes_registro'],
    ligacoes: ['entrega_pendencias.fatura_id = faturas.id', 'entrega_pendencias.chave = fatura_detalhes.chave_cte'],
  },
  TRATATIVAS: {
    finalidade: 'Central de solicitacoes: casos abertos, em analise ou finalizados por transportadora, fatura ou CT-e.',
    tabelas: ['tratativas', 'tratativa_historico'],
    ligacoes: ['tratativas.id = tratativa_historico.tratativa_id'],
  },
  NEGOCIACOES: {
    finalidade: 'Negociacoes de tabela de frete: novas transportadoras e reajustes em andamento ou concluidos.',
    tabelas: ['tabelas_negociacao'],
    ligacoes: [],
  },
};

export const DESCRICOES_TABELAS_ADA = {
  tabelas_negociacao: 'Negociacoes de frete (novas tabelas e reajustes). Colunas: transportadora, canal (ATACADO/B2C/AMBOS), origem, tipo_negociacao (NOVA_TABELA/REAJUSTE_TABELA_EXISTENTE), status_gestao (EM_NEGOCIACAO/CONCLUIDA/CANCELADA), data_inicio_prevista, numero_amd, observacao, usuario_nome (negociador responsavel), created_at. Para contar abertas: filtrar status_gestao = EM_NEGOCIACAO.',
  provisao_ctes_snapshots: 'Cabecalho dos snapshots de provisao de CT-es; use o snapshot mais recente compativel com o periodo pedido.',
  provisao_ctes_snapshot_itens: 'Itens detalhados de um snapshot de provisao; sempre filtrar por snapshot_id ou referencia especifica.',
  tracking_rows: 'Eventos e situacao de tracking; base grande, sempre filtrar por chave, CT-e, pedido ou periodo.',
  transporte_autorizacoes: 'Fila e historico das autorizacoes de transporte/lotacao.',
  entrega_pendencias: 'Pendencias de entrega ligadas a fatura e CT-e.',
  importacoes_registro: 'Registro operacional das importacoes, com tipo, status, quantidade e horario.',
};

export const TABELAS_ADA_PRIORITARIAS = [...new Set(Object.values(MAPA_SUPABASE_ADA).flatMap((d) => d.tabelas))];

const PADROES_SENSIVEIS = [/senha/i, /password/i, /secret/i, /token/i, /dados_bancarios/i, /usuarios/i, /sessoes/i];
const PADROES_NAO_OPERACIONAIS = [/^bkp_/i, /_bkp_/i, /backup/i, /^tmp_/i, /_lixeira$/i];

export function fonteSeguraParaAda(nome = '') {
  return ![...PADROES_SENSIVEIS, ...PADROES_NAO_OPERACIONAIS].some((padrao) => padrao.test(String(nome)));
}

export function dominioDaTabela(nome) {
  return Object.entries(MAPA_SUPABASE_ADA).find(([, d]) => d.tabelas.includes(nome))?.[0] || null;
}

export const CONHECIMENTO_MAPA_SUPABASE_ADA = `MAPA DO SUPABASE DA ADA:
- FATURAS: faturas -> fatura_detalhes -> auditoria_fatura_historico/financeiro_pagamentos.
- CT-e: fatura_detalhes.chave_cte -> auditoria_cte_resultados/realizado_local_ctes/ctes_lancamentos_sap.
- Tabela de frete (3 passos): (1) transportadoras ilike %nome% -> pegar id; (2) origens filtro transportadora_id = id -> pegar origem_id pelo canal/cidade, excluir status INATIVA; (3) rotas ou cotacoes ou generalidades filtro origem_id. NUNCA consultar rotas/cotacoes/generalidades sem filtro origem_id.
- cotacoes NAO tem FK para rotas.id. Ligacao e por texto: cotacoes.origem_id = rotas.origem_id AND cotacoes.rota = rotas.nome_rota.
- origem_equivalencias: transportadora que opera de cidade A auditada pela tabela de cidade B; checar antes de concluir que falta cobertura.
- Provisao: provisao_ctes_snapshots -> provisao_ctes_snapshot_itens.
- Operacao: lotacao_cargas, transporte_autorizacoes, entrega_pendencias, tracking_rows e importacoes_registro.
- Tratativas (central de solicitacoes): usar buscar_tratativa (protocolo TRT-NNN, fatura, cte ou transportadora); historico em tratativa_historico.
- NEGOCIACOES de tabela de frete: tabela = tabelas_negociacao. Colunas principais: transportadora, canal (ATACADO/B2C/AMBOS), origem, tipo_negociacao (NOVA_TABELA/REAJUSTE_TABELA_EXISTENTE), status_gestao (EM_NEGOCIACAO = abertas, CONCLUIDA, CANCELADA), usuario_nome (negociador responsavel), data_inicio_prevista, numero_amd, created_at. Para contar abertas: filtrar status_gestao eq EM_NEGOCIACAO com contar=true. Para listar por negociador: agrupar por usuario_nome.
Escolha primeiro o dominio, depois consulte. Uma linha vazia nao prova ausencia. Informe tabela, filtros e data da evidencia. Nao consulte senhas, tokens, sessoes, dados bancarios, backups, temporarias ou lixeiras.`;
