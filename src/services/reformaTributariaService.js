import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import {
  PADRAO_REFORMA,
  PREFIXO_VERSAO_REFORMA,
  chaveTabelaReforma,
  criarContextoReforma,
  ehGrupoReforma,
  escalarLinhaReforma,
  fatorReducao,
  planejarPropagacao,
  resolverConfigReforma,
  setContextoReforma,
} from '../utils/reformaTributaria.js';

const TTL_MS = 60000;
let cache = null;

function cliente() {
  if (!isSupabaseConfigured()) throw new Error('Supabase não configurado.');
  return getSupabaseClient();
}

const nulo = (v) => (v === '' || v === undefined ? null : v);
const numeroOuNulo = (v) => (nulo(v) === null ? null : Number(String(v).replace(',', '.')));

async function todas(montar) {
  const linhas = [];
  for (let inicio = 0; ; inicio += 1000) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await montar().range(inicio, inicio + 999);
    if (error) throw error;
    linhas.push(...(data || []));
    if (!data || data.length < 1000) return linhas;
  }
}

function mapTransportadora(row) {
  return {
    transportadoraId: row.transportadora_id,
    nome: row.nome || '',
    regime: row.regime || '',
    pisCofins: row.pis_cofins_pct,
    desconto: row.desconto_pct,
    aplicarReducao: row.aplicar_reducao,
  };
}

function mapTabela(row) {
  return {
    chave: row.chave,
    transportadoraId: row.transportadora_id,
    origemId: row.origem_id,
    grupo: row.grupo || '',
    negociacaoId: row.negociacao_id,
    tipoPrecificacao: row.tipo_precificacao,
    aplicarReducao: row.aplicar_reducao,
    pisCofins: row.pis_cofins_pct,
    desconto: row.desconto_pct,
    arquivada: row.arquivada,
    fatorEfetivacao: row.fator_efetivacao,
    vigenciaEfetivacao: row.vigencia_efetivacao,
    efetivadaEm: row.efetivada_em,
    efetivadaPor: row.efetivada_por,
  };
}

export async function carregarDadosReforma() {
  const supabase = cliente();
  const [global, aliquotas, transportadoras, tabelas] = await Promise.all([
    supabase.from('reforma_global').select('*').eq('id', 1).maybeSingle(),
    supabase.from('reforma_aliquotas').select('*').order('data_inicio'),
    todas(() => supabase.from('reforma_transportadoras').select('*').order('transportadora_id')),
    todas(() => supabase.from('reforma_tabelas').select('*').order('chave')),
  ]);
  if (global.error) throw global.error;
  if (aliquotas.error) throw aliquotas.error;
  return {
    global: {
      // Chave geral. Desligada (stand-by) ou sem a coluna, o calculo fica como antes da reforma.
      ativa: global.data?.ativa === true,
      dataInicio: global.data?.data_inicio || PADRAO_REFORMA.dataInicio,
      auditoriaUsaBrutoReforma: global.data?.auditoria_usa_bruto_reforma ?? true,
      regimes: { ...PADRAO_REFORMA.regimes, ...(global.data?.regimes || {}) },
    },
    aliquotas: (aliquotas.data || []).map((a) => ({
      id: a.id, inicio: a.data_inicio, fim: a.data_fim || '', cbs: Number(a.cbs_pct), ibs: Number(a.ibs_pct),
    })),
    transportadoras: transportadoras.map(mapTransportadora),
    tabelas: tabelas.map(mapTabela),
  };
}

// Carrega o contexto e, se a regra estiver ligada, ativa no motor. Sem as tabelas (migration pendente) a regra fica
// desligada e o calculo continua exatamente como antes.
export async function carregarContextoReforma({ forcar = false } = {}) {
  if (!isSupabaseConfigured()) return null;
  if (!forcar && cache && Date.now() - cache.ts < TTL_MS) return cache.promessa;
  const promessa = carregarDadosReforma()
    .then((dados) => {
      // As telas de cadastro recebem o contexto mesmo em stand-by; o motor so recebe com a regra ligada.
      const contexto = { ...criarContextoReforma(dados), ativo: dados.global.ativa };
      setContextoReforma(contexto.ativo ? contexto : null);
      return contexto;
    })
    .catch((error) => {
      const semMigration = /reforma_|schema cache|does not exist|42P01|PGRST205/i.test(`${error?.code || ''} ${error?.message || ''}`);
      if (!semMigration) console.warn('[Reforma Tributária] configuração não carregada:', error?.message || error);
      cache = null;
      if (semMigration) setContextoReforma(null);
      return null;
    });
  cache = { ts: Date.now(), promessa };
  return promessa;
}

async function registrarLog(linhas) {
  const lista = linhas.filter(Boolean);
  if (!lista.length) return;
  const { error } = await cliente().from('reforma_log').insert(lista);
  if (error) throw error;
}

function diffLog(antes = {}, depois = {}, campos, base) {
  return campos
    .filter((campo) => String(antes?.[campo] ?? '') !== String(depois?.[campo] ?? ''))
    .map((campo) => ({
      ...base,
      campo,
      valor_anterior: antes?.[campo] === null || antes?.[campo] === undefined ? null : String(antes[campo]),
      valor_novo: depois?.[campo] === null || depois?.[campo] === undefined ? null : String(depois[campo]),
    }));
}

export async function listarLogReforma(limite = 200) {
  const { data, error } = await cliente().from('reforma_log').select('*').order('created_at', { ascending: false }).limit(limite);
  if (error) throw error;
  return data || [];
}

export async function salvarGlobalReforma(global, usuario = '') {
  const supabase = cliente();
  const atual = (await carregarDadosReforma()).global;
  const { error } = await supabase.from('reforma_global').upsert({
    id: 1,
    ativa: Boolean(global.ativa),
    data_inicio: global.dataInicio,
    auditoria_usa_bruto_reforma: Boolean(global.auditoriaUsaBrutoReforma),
    regimes: global.regimes,
    updated_at: new Date().toISOString(),
    updated_by: usuario,
  });
  if (error) throw error;
  const plano = (g) => ({
    ativa: g.ativa,
    dataInicio: g.dataInicio,
    auditoriaUsaBrutoReforma: g.auditoriaUsaBrutoReforma,
    regimes: JSON.stringify(g.regimes),
  });
  await registrarLog(diffLog(plano(atual), plano(global), ['ativa', 'dataInicio', 'auditoriaUsaBrutoReforma', 'regimes'], { entidade: 'global', origem: 'manual', usuario }));
  await carregarContextoReforma({ forcar: true });
}

export async function salvarAliquotaReforma(aliquota, usuario = '') {
  const linha = {
    data_inicio: aliquota.inicio,
    data_fim: nulo(aliquota.fim),
    cbs_pct: numeroOuNulo(aliquota.cbs) || 0,
    ibs_pct: numeroOuNulo(aliquota.ibs) || 0,
  };
  const supabase = cliente();
  const { error } = aliquota.id
    ? await supabase.from('reforma_aliquotas').update(linha).eq('id', aliquota.id)
    : await supabase.from('reforma_aliquotas').insert(linha);
  if (error) throw error;
  await registrarLog([{
    entidade: 'global', campo: 'aliquota_cbs_ibs', valor_novo: `${linha.data_inicio} a ${linha.data_fim || '...'}: CBS ${linha.cbs_pct} + IBS ${linha.ibs_pct}`, origem: 'manual', usuario,
  }]);
  await carregarContextoReforma({ forcar: true });
}

export async function excluirAliquotaReforma(aliquota, usuario = '') {
  const { error } = await cliente().from('reforma_aliquotas').delete().eq('id', aliquota.id);
  if (error) throw error;
  await registrarLog([{ entidade: 'global', campo: 'aliquota_cbs_ibs', valor_anterior: `${aliquota.inicio}: CBS ${aliquota.cbs} + IBS ${aliquota.ibs}`, origem: 'manual', usuario }]);
  await carregarContextoReforma({ forcar: true });
}

export async function listarTransportadorasReforma() {
  return todas(() => cliente().from('transportadoras').select('id, nome, status').order('nome'));
}

// Todas as "tabelas" da transportadora: cada origem/canal e cada tabela alternativa dela.
export async function listarTabelasDaTransportadora(transportadoraId) {
  const supabase = cliente();
  const { data: origens, error } = await supabase.from('origens')
    .select('id, cidade, canal, status').eq('transportadora_id', transportadoraId).order('cidade');
  if (error) throw error;
  const ids = (origens || []).map((o) => o.id);
  if (!ids.length) return [];
  const [generalidades, cotacoesAlternativas, configs] = await Promise.all([
    todas(() => supabase.from('generalidades').select('origem_id, grupo_tabela_alternativa, vigencia_inicio').in('origem_id', ids).order('origem_id')),
    todas(() => supabase.from('cotacoes').select('origem_id, grupo_tabela_alternativa').in('origem_id', ids).not('grupo_tabela_alternativa', 'is', null).order('id')),
    todas(() => supabase.from('reforma_tabelas').select('*').eq('transportadora_id', transportadoraId).order('chave')),
  ]);
  const porChave = new Map(configs.map((c) => [c.chave, mapTabela(c)]));
  const tabelas = [];
  (origens || []).forEach((origem) => {
    const grupos = new Set(['']);
    [...generalidades, ...cotacoesAlternativas]
      .filter((l) => l.origem_id === origem.id && l.grupo_tabela_alternativa)
      .forEach((l) => grupos.add(l.grupo_tabela_alternativa));
    grupos.forEach((grupo) => {
      if (ehGrupoReforma(grupo)) return;
      const chave = chaveTabelaReforma({ origemId: origem.id, grupo });
      const efetivada = generalidades.find((g) => g.origem_id === origem.id && g.grupo_tabela_alternativa === `${PREFIXO_VERSAO_REFORMA}${grupo}`);
      const config = porChave.get(chave) || null;
      tabelas.push({
        chave,
        origemId: origem.id,
        transportadoraId,
        grupo,
        cidade: origem.cidade,
        canal: origem.canal,
        status: origem.status,
        config,
        tipoPrecificacao: config?.tipoPrecificacao || 'PRE',
        efetivadaDesde: efetivada?.vigencia_inicio || '',
      });
    });
  });
  return tabelas;
}

export async function salvarConfigTransportadora(transportadora, config, usuario = '', origemLog = 'manual') {
  const supabase = cliente();
  const { data: atual, error: erroAtual } = await supabase.from('reforma_transportadoras')
    .select('*').eq('transportadora_id', transportadora.id).maybeSingle();
  if (erroAtual) throw erroAtual;
  const linha = {
    transportadora_id: transportadora.id,
    nome: transportadora.nome,
    regime: nulo(config.regime),
    pis_cofins_pct: numeroOuNulo(config.pisCofins),
    desconto_pct: numeroOuNulo(config.desconto),
    aplicar_reducao: config.aplicarReducao ?? null,
    updated_at: new Date().toISOString(),
    updated_by: usuario,
  };
  const { error } = await supabase.from('reforma_transportadoras').upsert(linha, { onConflict: 'transportadora_id' });
  if (error) throw error;
  await registrarLog(diffLog(atual || {}, linha, ['regime', 'pis_cofins_pct', 'desconto_pct', 'aplicar_reducao'], {
    entidade: 'transportadora', entidade_id: transportadora.id, entidade_nome: transportadora.nome, origem: origemLog, usuario,
  }));
  await carregarContextoReforma({ forcar: true });
}

// patch: { tipoPrecificacao, aplicarReducao, pisCofins, desconto }. Campo null = volta a herdar.
export async function salvarConfigTabela(tabela, patch, usuario = '', origemLog = 'manual') {
  const supabase = cliente();
  const { data: atual, error: erroAtual } = await supabase.from('reforma_tabelas').select('*').eq('chave', tabela.chave).maybeSingle();
  if (erroAtual) throw erroAtual;
  const linha = {
    chave: tabela.chave,
    transportadora_id: tabela.transportadoraId || null,
    origem_id: tabela.origemId || null,
    grupo: tabela.grupo || '',
    negociacao_id: tabela.negociacaoId || null,
    updated_at: new Date().toISOString(),
    updated_by: usuario,
  };
  if ('tipoPrecificacao' in patch) linha.tipo_precificacao = nulo(patch.tipoPrecificacao);
  if ('aplicarReducao' in patch) linha.aplicar_reducao = patch.aplicarReducao ?? null;
  if ('pisCofins' in patch) linha.pis_cofins_pct = numeroOuNulo(patch.pisCofins);
  if ('desconto' in patch) linha.desconto_pct = numeroOuNulo(patch.desconto);
  const { error } = await supabase.from('reforma_tabelas').upsert(linha, { onConflict: 'chave' });
  if (error) throw error;
  const campos = ['tipo_precificacao', 'aplicar_reducao', 'pis_cofins_pct', 'desconto_pct'].filter((c) => c in linha);
  await registrarLog(diffLog(atual || {}, linha, campos, {
    entidade: 'tabela', entidade_id: tabela.chave, entidade_nome: tabela.nome || tabela.cidade || '', origem: origemLog, usuario,
  }));
  await carregarContextoReforma({ forcar: true });
}

export const voltarAHerdar = (tabela, usuario) => salvarConfigTabela(tabela, { aplicarReducao: null, pisCofins: null, desconto: null }, usuario);

export async function prepararPropagacao(transportadoraId) {
  const tabelas = await listarTabelasDaTransportadora(transportadoraId);
  const contexto = await carregarContextoReforma({ forcar: true });
  return planejarPropagacao(tabelas, contexto);
}

// "Aplicar a todas = Sim": as que herdam passam a valer o novo padrao; as ajustadas marcadas
// pelo usuario voltam a herdar. Tabelas pos-reforma nunca sao tocadas.
export async function propagarParaTabelas(transportadora, plano, chavesSobrescrever = [], usuario = '', origemLog = 'propagacao') {
  const sobrescrever = plano.ajustadas.filter((t) => chavesSobrescrever.includes(t.chave));
  for (const tabela of sobrescrever) {
    // eslint-disable-next-line no-await-in-loop
    await salvarConfigTabela({ ...tabela, nome: `${transportadora.nome} ${tabela.cidade}` }, { aplicarReducao: null, pisCofins: null, desconto: null }, usuario, origemLog);
  }
  await registrarLog(plano.herdando.map((tabela) => ({
    entidade: 'tabela', entidade_id: tabela.chave, entidade_nome: `${transportadora.nome} ${tabela.cidade} ${tabela.canal}`.trim(), campo: 'heranca', valor_novo: 'padrão da transportadora aplicado', origem: origemLog, usuario,
  })));
  return { aplicadas: plano.herdando.length + sobrescrever.length };
}

const TABELAS_VERSIONADAS = ['rotas', 'cotacoes', 'taxas_especiais'];

async function linhasDoGrupo(supabase, tabela, origemId, grupo) {
  return todas(() => {
    const consulta = supabase.from(tabela).select('*').eq('origem_id', origemId).order('id');
    return grupo ? consulta.eq('grupo_tabela_alternativa', grupo) : consulta.is('grupo_tabela_alternativa', null);
  });
}

function novaLinha(tabela, linha, fator, grupoNovo) {
  const { id, created_at: criado, updated_at: atualizado, ...resto } = escalarLinhaReforma(tabela, linha, fator);
  // `extra` e espalhado por cima das colunas na leitura: nao pode levar o id/grupo antigos.
  if (resto.extra) {
    const { id: idExtra, grupoTabelaAlternativa: grupoExtra, ...extra } = resto.extra;
    resto.extra = extra;
  }
  return { ...resto, grupo_tabela_alternativa: grupoNovo };
}

// Cria a NOVA VERSAO (valores x fator) como tabela com vigencia; a original fica intacta e arquivada,
// valendo para CT-es anteriores a vigencia.
export async function efetivarReforma({ transportadora, tabela, vigencia, usuario = '' }) {
  const supabase = cliente();
  if (!vigencia) throw new Error('Informe a partir de que data a nova versão vale.');
  if (tabela.efetivadaDesde) throw new Error('Essa tabela já foi efetivada.');
  if (tabela.tipoPrecificacao === 'POS') throw new Error('Essa tabela já é pós-reforma.');
  const contexto = await carregarContextoReforma({ forcar: true });
  if (!contexto) throw new Error('Configuração da reforma indisponível (migration pendente?).');
  if (!contexto.ativo) throw new Error('A reforma está em stand-by. Ligue a regra antes de efetivar.');
  const config = resolverConfigReforma(contexto, {
    transportadora: { id: transportadora.id, nome: transportadora.nome, varianteTabela: tabela.grupo || null },
    origem: { id: tabela.origemId },
  });
  if (!config.regime) throw new Error('Cadastre o regime tributário da transportadora antes de efetivar.');
  if (!config.aplicarReducao) throw new Error('A redução PIS/Cofins está desligada para essa tabela; não há o que efetivar.');
  const fator = fatorReducao(config.pisCofins, config.desconto);
  if (!(fator > 0 && fator < 1)) throw new Error('O fator calculado é 1: não há redução a efetivar.');

  const grupo = tabela.grupo || '';
  const grupoNovo = `${PREFIXO_VERSAO_REFORMA}${grupo}`;
  const { data: generalidades, error } = await supabase.from('generalidades').select('*').eq('origem_id', tabela.origemId);
  if (error) throw error;
  const generalidade = generalidades.find((g) => (g.grupo_tabela_alternativa || '') === grupo)
    || generalidades.find((g) => !g.grupo_tabela_alternativa);
  if (generalidades.some((g) => g.grupo_tabela_alternativa === grupoNovo)) throw new Error('Já existe uma versão efetivada para essa tabela.');

  const limpar = async () => {
    for (const nome of [...TABELAS_VERSIONADAS, 'generalidades']) {
      // eslint-disable-next-line no-await-in-loop
      await supabase.from(nome).delete().eq('origem_id', tabela.origemId).eq('grupo_tabela_alternativa', grupoNovo);
    }
  };

  const gravadas = {};
  try {
    await limpar(); // restos de uma tentativa interrompida
    for (const nome of TABELAS_VERSIONADAS) {
      // eslint-disable-next-line no-await-in-loop
      let linhas = await linhasDoGrupo(supabase, nome, tabela.origemId, grupo);
      if (nome === 'taxas_especiais' && grupo) {
        // Alternativa herda as taxas da principal nos destinos em que nao tem a propria.
        // eslint-disable-next-line no-await-in-loop
        const principais = await linhasDoGrupo(supabase, nome, tabela.origemId, '');
        const proprios = new Set(linhas.map((l) => l.ibge_destino));
        linhas = [...linhas, ...principais.filter((l) => !proprios.has(l.ibge_destino))];
      }
      const novas = linhas.map((linha) => novaLinha(nome, linha, fator, grupoNovo));
      for (let i = 0; i < novas.length; i += 500) {
        // eslint-disable-next-line no-await-in-loop
        const { error: erroInsert } = await supabase.from(nome).insert(novas.slice(i, i + 500));
        if (erroInsert) throw erroInsert;
      }
      gravadas[nome] = novas.length;
    }
    if (!gravadas.cotacoes) throw new Error('A tabela não tem cotações para efetivar.');
    // A vigencia entra por ultimo: sem ela o motor ignora as linhas novas.
    const base = novaLinha('generalidades', generalidade || { origem_id: tabela.origemId }, fator, grupoNovo);
    const { error: erroGen } = await supabase.from('generalidades').insert({
      ...base, origem_id: tabela.origemId, vigencia_inicio: vigencia, vigencia_fim: null,
    });
    if (erroGen) throw erroGen;
  } catch (falha) {
    await limpar();
    throw new Error(`Efetivação desfeita: ${falha.message || falha}`);
  }

  const agora = new Date().toISOString();
  const { error: erroConfig } = await supabase.from('reforma_tabelas').upsert({
    chave: tabela.chave,
    transportadora_id: transportadora.id,
    origem_id: tabela.origemId,
    grupo,
    arquivada: true,
    grupo_versao: grupoNovo,
    fator_efetivacao: fator,
    vigencia_efetivacao: vigencia,
    efetivada_em: agora,
    efetivada_por: usuario,
    updated_at: agora,
    updated_by: usuario,
  }, { onConflict: 'chave' });
  if (erroConfig) throw erroConfig;
  await registrarLog([{
    entidade: 'tabela', entidade_id: tabela.chave, entidade_nome: `${transportadora.nome} ${tabela.cidade} ${tabela.canal}`.trim(), campo: 'efetivacao', valor_novo: `fator ${fator.toFixed(6)} a partir de ${vigencia}`, origem: 'efetivacao', usuario,
  }]);
  await carregarContextoReforma({ forcar: true });
  return { fator, gravadas };
}

// Grupo IBSCBS do XML original do CT-e (quando guardado). Map(chave -> valor); sem XML, sem entrada.
export async function buscarCbsIbsDestacado(chaves = []) {
  const mapa = new Map();
  const supabase = cliente();
  const lista = [...new Set(chaves.filter(Boolean))];
  for (let i = 0; i < lista.length; i += 100) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await supabase.from('cte_xml_originais').select('chave_cte, xml_base64').in('chave_cte', lista.slice(i, i + 100));
    if (error) throw error;
    (data || []).forEach((row) => {
      const valor = lerCbsIbsXml(atob(String(row.xml_base64 || '')));
      if (valor !== null) mapa.set(row.chave_cte, valor);
    });
  }
  return mapa;
}

// Soma vIBS + vCBS do grupo IBSCBS. Leitura por texto: so precisa dos dois totais.
export function lerCbsIbsXml(xml) {
  const grupo = String(xml || '').match(/<(?:\w+:)?IBSCBS\b[\s\S]*?<\/(?:\w+:)?IBSCBS>/);
  if (!grupo) return null;
  const valor = (tag) => Number(grupo[0].match(new RegExp(`<(?:\\w+:)?${tag}>\\s*([\\d.]+)\\s*<`))?.[1] ?? NaN);
  const partes = [valor('vIBS'), valor('vCBS')].filter(Number.isFinite);
  return partes.length ? partes.reduce((a, b) => a + b, 0) : null;
}
