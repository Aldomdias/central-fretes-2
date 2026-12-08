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
    finalidade: 'Negociacoes de tabela de frete: novas transportadoras e reajustes em andamento ou concluidos. tabelas_negociacao_itens tem as linhas de frete (rotas, faixas de peso e valores).',
    tabelas: ['tabelas_negociacao', 'tabelas_negociacao_itens'],
    ligacoes: ['tabelas_negociacao.id = tabelas_negociacao_itens.tabela_negociacao_id'],
  },
  ROBO_AUDITOR: {
    finalidade: 'Estatisticas do Robo Auditor: quantas faturas foram analisadas e enviadas para aprovacao da gestao por periodo.',
    tabelas: ['auditor_robo_rodadas', 'auditor_robo_execucoes'],
    ligacoes: ['auditor_robo_rodadas.id = auditor_robo_execucoes.rodada_id'],
  },
};

export const DESCRICOES_TABELAS_ADA = {
  tabelas_negociacao: 'Negociacoes de frete (novas tabelas e reajustes). Colunas: transportadora (nome texto), canal (ATACADO/B2C/B2C+ATACADO), origem (cidade texto), tipo_negociacao (NOVA_TABELA/REAJUSTE_TABELA_EXISTENTE), status (EM TESTE/PROMOVIDA PARA OFICIAL/CANCELADA), status_gestao (EM_NEGOCIACAO/CONCLUIDA/CANCELADA), incluir_simulacao (bool: true = aparece no simulador), tipo_tabela (FRACIONADO/LOTACAO), transportadora_id (UUID FK se vinculada), cnpj_raiz_transportadora, data_inicio_vigencia, numero_amd. Para simulacao: filtrar incluir_simulacao=true e tipo_tabela=FRACIONADO.',
  tabelas_negociacao_itens: 'Linhas de frete de uma negociacao. FK: tabela_negociacao_id. Colunas: cidade_origem, uf_origem, cidade_destino, uf_destino, ibge_destino, peso_inicial, peso_final, frete_minimo, taxa_aplicada, excesso_kg, valor_excedente, gris, advalorem, pedagio, tda, tde. Tabela valida tem frete_minimo>0 OU taxa_aplicada>0 em pelo menos parte das linhas; tabela importada errada tem todos esses campos = 0.',
  provisao_ctes_snapshots: 'Cabecalho dos snapshots de provisao de CT-es; use o snapshot mais recente compativel com o periodo pedido.',
  provisao_ctes_snapshot_itens: 'Itens detalhados de um snapshot de provisao; sempre filtrar por snapshot_id ou referencia especifica.',
  tracking_rows: 'Eventos e situacao de tracking; base grande, sempre filtrar por chave, CT-e, pedido ou periodo.',
  transporte_autorizacoes: 'Fila e historico das autorizacoes de transporte/lotacao.',
  entrega_pendencias: 'Pendencias de entrega ligadas a fatura e CT-e.',
  importacoes_registro: 'Registro operacional das importacoes, com tipo, status, quantidade e horario.',
  auditor_robo_rodadas: 'Cada execucao do Robo Auditor. Colunas: created_at, analisadas (faturas processadas), enviadas_gestao (foram direto para aprovacao), laudos (precisaram de laudo), reavaliadas, estourou_tempo (bool), erros, origem. NAO use execucoes para contar: some analisadas+enviadas_gestao das rodadas.',
  auditor_robo_execucoes: 'Detalhe por fatura em uma rodada. Colunas: fatura_id, numero_fatura, transportadora, decisao (ENVIAR_APROVACAO|ENVIAR_LAUDO|REVISAO_AUDITOR), acao_executada (bool), executado_em, valor_fatura, valor_descontar, auditor_nome.',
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
- NEGOCIACOES de tabela de frete: tabela = tabelas_negociacao. Colunas principais: transportadora, canal (ATACADO/B2C/B2C+ATACADO), origem, tipo_negociacao (NOVA_TABELA/REAJUSTE_TABELA_EXISTENTE), status_gestao (EM_NEGOCIACAO = abertas, CONCLUIDA, CANCELADA), incluir_simulacao (bool), tipo_tabela (FRACIONADO/LOTACAO), data_inicio_vigencia, numero_amd. Para contar abertas: filtrar status_gestao eq EM_NEGOCIACAO com contar=true.
- ITENS DA NEGOCIACAO: tabelas_negociacao_itens (FK: tabela_negociacao_id). Tem as linhas de frete com faixas de peso e valores. Checar se ha itens e se frete_minimo ou taxa_aplicada > 0.
- DIAGNOSTICO "nao esta simulando" (transportadora nao aparece ou retorna zero no simulador): (1) buscar transportadora: transportadoras ilike %nome% -> pegar id e cnpj_raiz; (2) buscar origens: origens filtro transportadora_id -> checar canal (B2C+ATACADO cobre ambos), status (nao pode ser INATIVA); (3) buscar tabelas: tabelas_negociacao ilike %nome% -> checar incluir_simulacao=true e tipo_tabela=FRACIONADO. Status PROMOVIDA PARA OFICIAL e o status operacional; EM TESTE ainda nao esta em producao; (4) para cada tabela encontrada: tabelas_negociacao_itens filtro tabela_negociacao_id -> contar linhas e checar se frete_minimo>0 ou taxa_aplicada>0. Tabela com 0 linhas OU com todos os valores zerados nao simula. Essa e a causa mais comum de "nao esta simulando".
Escolha primeiro o dominio, depois consulte. Uma linha vazia nao prova ausencia. Informe tabela, filtros e data da evidencia. Nao consulte senhas, tokens, sessoes, dados bancarios, backups, temporarias ou lixeiras.`;
