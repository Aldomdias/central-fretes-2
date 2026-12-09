/**
 * POST /api/ada-negociacao — ADA grava tabela diretamente na negociacao.
 * Chamado pelo worker local (scripts/ada-worker.mjs) via scripts/ada/cadastro.mjs.
 * Variaveis: SUPABASE_URL (ou VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET (opcional).
 */
import { createClient } from '@supabase/supabase-js';
import { negociacaoDoPacote, generalidadesDoPacote } from '../src/utils/pacoteAmd.js';

export const config = { maxDuration: 60 };

const LIMITE_DB = 999999999;
const nDb = (v) => { const n = Number(v) || 0; return Math.max(-LIMITE_DB, Math.min(LIMITE_DB, n)); };
const txt = (v) => String(v ?? '').trim();
const up = (v) => txt(v).toUpperCase();
const int = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : 0; };
const num = (v) => Number(v) || 0;

function montarLinha(tabela, item, rodada) {
  const base = item.dados_originais && typeof item.dados_originais === 'object' ? item.dados_originais : item;
  return {
    tabela_negociacao_id: tabela.id,
    transportadora:   tabela.transportadora,
    canal:            tabela.canal,
    tipo_tabela:      tabela.tipo_tabela,
    cidade_origem:    txt(tabela.origem) || txt(item.cidade_origem),
    uf_origem:        up(tabela.uf_origem) || up(item.uf_origem),
    ibge_origem:      txt(item.ibge_origem),
    cidade_destino:   txt(item.cidade_destino),
    uf_destino:       up(item.uf_destino),
    ibge_destino:     txt(item.ibge_destino),
    faixa_peso:       txt(item.faixa_peso),
    peso_inicial:     nDb(item.peso_inicial),
    peso_final:       nDb(item.peso_final),
    frete_minimo:     nDb(item.frete_minimo),
    taxa_aplicada:    nDb(item.taxa_aplicada),
    frete_percentual: nDb(item.frete_percentual),
    excesso_kg:       nDb(item.excesso_kg),
    valor_excedente:  nDb(item.valor_excedente),
    prazo:            int(item.prazo),
    tipo_veiculo:     txt(item.tipo_veiculo),
    valor_lotacao:    nDb(item.valor_lotacao),
    km:               nDb(item.km),
    icms:             nDb(item.icms),
    gris:             nDb(item.gris),
    advalorem:        nDb(item.advalorem),
    pedagio:          nDb(item.pedagio),
    tas:              nDb(item.tas),
    tda:              nDb(item.tda),
    tde:              nDb(item.tde),
    outras_taxas:     nDb(item.outras_taxas),
    origem_importacao: txt(item.origem_importacao) || 'ADA',
    observacao:       txt(item.observacao),
    dados_originais:  { ...base, tipo_item: item.tipo_item, rodada: rodada || null },
  };
}

function montarLinhaTaxa(tabelaId, taxa) {
  return {
    tabela_negociacao_id: tabelaId,
    ibge_destino:     txt(taxa.ibge_destino || taxa.ibgeDestino),
    uf_destino:       up(taxa.uf_destino || taxa.ufDestino),
    cidade_destino:   txt(taxa.cidade_destino || taxa.cidadeDestino),
    tda:              num(taxa.tda),
    tdr:              num(taxa.tdr),
    trt:              num(taxa.trt),
    suframa:          num(taxa.suframa),
    outras_taxas:     num(taxa.outras_taxas || taxa.outras),
    gris:             num(taxa.gris),
    gris_minimo:      num(taxa.gris_minimo || taxa.grisMinimo),
    advalorem:        num(taxa.advalorem || taxa.adVal),
    advalorem_minimo: num(taxa.advalorem_minimo || taxa.adValMinimo),
    observacao:       txt(taxa.observacao),
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const segredo = process.env.CRON_SECRET;
  if (segredo) {
    const auth = req.headers.authorization || '';
    if (auth !== `Bearer ${segredo}`) return res.status(401).json({ error: 'Nao autorizado.' });
  }

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(500).json({ error: 'Variaveis Supabase nao configuradas.' });

  const db = createClient(url, key, { auth: { persistSession: false } });

  const { perguntaId, pacote } = req.body || {};
  if (!perguntaId || !pacote) return res.status(400).json({ error: 'Faltam perguntaId e pacote.' });

  const { data: perg, error: errPerg } = await db
    .from('ia_perguntas').select('id, origem').eq('id', perguntaId).single();
  if (errPerg || !perg) return res.status(404).json({ error: 'Pergunta nao encontrada.' });

  const negociacaoId = perg.origem?.negociacao_id;
  if (!negociacaoId) return res.status(400).json({ error: 'Pergunta nao tem negociacao vinculada.' });

  const { data: tabela, error: errTab } = await db
    .from('tabelas_negociacao')
    .select('id, transportadora, canal, tipo_tabela, origem, uf_origem, status, generalidades')
    .eq('id', negociacaoId).single();
  if (errTab || !tabela) return res.status(404).json({ error: 'Negociacao nao encontrada.' });

  let conv;
  try {
    conv = negociacaoDoPacote(pacote);
  } catch (e) {
    return res.status(422).json({ error: e.message });
  }

  const { count: qtdAnterior } = await db
    .from('tabelas_negociacao_itens')
    .select('id', { count: 'exact', head: true })
    .eq('tabela_negociacao_id', negociacaoId);
  const nAnterior = qtdAnterior || 0;

  const linhas = conv.itens.map((item) => montarLinha(tabela, item, 1));

  const { error: errDel } = await db
    .from('tabelas_negociacao_itens').delete().eq('tabela_negociacao_id', negociacaoId);
  if (errDel) return res.status(500).json({ error: `Erro ao limpar itens: ${errDel.message}` });

  for (let i = 0; i < linhas.length; i += 1000) {
    const { error: errIns } = await db.from('tabelas_negociacao_itens').insert(linhas.slice(i, i + 1000));
    if (errIns) return res.status(500).json({ error: `Erro ao inserir itens: ${errIns.message}` });
  }

  if (conv.taxasDestino?.length) {
    await db.from('tabelas_negociacao_taxas_destino').delete().eq('tabela_negociacao_id', negociacaoId);
    const linhasTaxas = conv.taxasDestino.map((t) => montarLinhaTaxa(negociacaoId, t));
    for (let i = 0; i < linhasTaxas.length; i += 500) {
      await db.from('tabelas_negociacao_taxas_destino').insert(linhasTaxas.slice(i, i + 500));
    }
  }

  const gen = generalidadesDoPacote(pacote, tabela.generalidades || {});
  const novoStatus = tabela.status === 'EM NEGOCIAÇÃO' ? 'EM TESTE' : tabela.status;
  await db.from('tabelas_negociacao').update({
    generalidades: gen,
    origem_importacao: 'ADA',
    status: novoStatus,
  }).eq('id', negociacaoId);

  const nRotas = conv.itens.filter((i) => i.tipo_item === 'ROTA').length;
  const nCotacoes = conv.itens.filter((i) => i.tipo_item === 'COTACAO').length;
  const nTaxas = conv.taxasDestino?.length || 0;

  return res.json({
    ok: true,
    rotas:    nRotas,
    cotacoes: nCotacoes,
    taxas:    nTaxas,
    arquivo:  { arquivados: nAnterior, total: nAnterior },
    backup:   nAnterior > 0 ? `${nAnterior} item(ns) substituído(s)` : 'nenhum item anterior',
  });
}
