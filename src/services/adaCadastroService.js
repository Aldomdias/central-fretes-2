// Envio da tabela conferida pela ADA, sempre por clique da pessoa.
import { getSupabaseClient } from '../lib/supabaseClient';
import { urlAnexo } from './iaPerguntasService';
import { atualizarTabelaNegociacao, criarTabelaNegociacao, DEFAULT_GENERALIDADES, excluirTabelaNegociacao, substituirItensTabelaNegociacao, substituirTaxasDestino } from './tabelasNegociacaoService';
import { listarOrigensOficiaisTransportadoraDb, localizarTransportadoraOficialDb, salvarSecaoDb } from './freteDatabaseService';
import { generalidadesDoPacote, negociacaoDoPacote, validarPacoteAmd } from '../utils/pacoteAmd';

export async function carregarPacoteAmd(anexo) {
  const r = await fetch(urlAnexo(anexo));
  if (!r.ok) throw new Error('Não consegui abrir o arquivo da ADA.');
  return validarPacoteAmd(await r.json());
}

const marca = (numero) => `[ADA pedido #${numero}]`;
const semAcento = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
async function linhas(tabela, campo, id, limite = 50) {
  const { data, error } = await getSupabaseClient().from(tabela).select('*').eq(campo, id).limit(limite);
  if (error) throw new Error(error.message);
  return data || [];
}

async function todasLinhas(tabela, origemId) {
  const out = [];
  for (let de = 0; ; de += 1000) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await getSupabaseClient().from(tabela).select('*').eq('origem_id', origemId).range(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if ((data || []).length < 1000) return out;
  }
}

const principal = (x) => !x.grupo_tabela_alternativa;
const n6 = (v) => Math.round((Number(v) || 0) * 1e6) / 1e6;
const chaveRotaPacote = (x) => [x.ibgeDestino, x.cotacao || x.nomeRota, n6(x.prazoEntregaDias), x.cepInicial || '', x.cepFinal || ''].join('|');
const chaveRotaDb = (x) => [x.ibge_destino, x.nome_rota, n6(x.prazo_entrega_dias), x.cep_inicial || '', x.cep_final || ''].join('|');
const chaveCotPacote = (x) => [x.rota, n6(x.pesoMin), n6(x.pesoMax), n6(x.rsKg), n6(x.excesso), n6(x.percentual), n6(x.valorFixo), n6(x.freteMinimo)].join('|');
const chaveCotDb = (x) => [x.rota, n6(x.peso_min), n6(x.peso_max), n6(x.rs_kg), n6(x.excesso), n6(x.percentual), n6(x.valor_fixo), n6(x.extra?.freteMinimo)].join('|');
const iguais = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const ordena = (l) => [...l].sort((a, b) => a.localeCompare(b));

async function validarEspelho(origemId, pacote) {
  const [rotas, cotacoes, taxas] = await Promise.all(['rotas', 'cotacoes', 'taxas_especiais'].map((t) => todasLinhas(t, origemId)));
  const rDb = rotas.filter(principal); const cDb = cotacoes.filter(principal); const tDb = taxas.filter(principal);
  const rOk = iguais(ordena(pacote.rotas.map(chaveRotaPacote)), ordena(rDb.map(chaveRotaDb)));
  const cOk = iguais(ordena(pacote.cotacoes.map(chaveCotPacote)), ordena(cDb.map(chaveCotDb)));
  const duplicadas = new Set(); const vistos = new Set();
  rDb.forEach((r) => { const k = `${r.ibge_destino}|${r.cep_inicial || ''}|${r.cep_final || ''}`; if (vistos.has(k)) duplicadas.add(k); vistos.add(k); });
  if (!rOk || !cOk || tDb.length !== pacote.taxas.length || duplicadas.size) {
    throw new Error(`A gravação não ficou espelhada (rotas ${rDb.length}/${pacote.rotas.length}, preços ${cDb.length}/${pacote.cotacoes.length}, taxas ${tDb.length}/${pacote.taxas.length}, duplicadas ${duplicadas.size}). O backup foi preservado para recuperação.`);
  }
  return { rotas: rDb.length, cotacoes: cDb.length, taxas: tDb.length, duplicadas: 0 };
}

export async function enviarParaNegociacao({ pacote, pergunta, sessao, onProgress }) {
  const conv = negociacaoDoPacote(pacote);
  if (!pacote.rotas.length || !pacote.cotacoes.length) throw new Error('Este pedido só tem taxas. A negociação precisa de rotas e preços.');
  const { data: ja, error } = await getSupabaseClient().from('tabelas_negociacao').select('id').ilike('observacao', `%${marca(pergunta.numero)}%`).limit(1);
  if (error) throw new Error(error.message);
  if (ja?.length && !window.confirm('Este pedido já foi enviado para Negociações. Criar outra negociação assim mesmo?')) return null;
  const oficial = await localizarTransportadoraOficialDb(pacote.transportadora);
  const reajuste = pacote.operacao === 'reajuste' && oficial;
  const generalidades = { ...DEFAULT_GENERALIDADES, ...generalidadesDoPacote(pacote) };
  const tabela = await criarTabelaNegociacao({
    transportadora: oficial?.nome || pacote.transportadora,
    canal: pacote.canal,
    tipo_negociacao: reajuste ? 'REAJUSTE_TABELA_EXISTENTE' : 'NOVA_TABELA',
    transportadora_base_id: reajuste ? oficial.id : '',
    tipo_tabela: 'FRACIONADO',
    origem: pacote.origem,
    data_inicio_prevista: pacote.vigencia || null,
    origem_importacao: 'ADA',
    generalidades,
    observacao: `${marca(pergunta.numero)} Tabela conferida pela ADA.`,
    usuario: sessao,
  });
  try {
    await substituirItensTabelaNegociacao(tabela, conv.itens, { modo: 'total', origemImportacao: 'ADA', arquivo: `Pedido #${pergunta.numero}`, onProgress });
    await substituirTaxasDestino(tabela.id, conv.taxasDestino);
    await atualizarTabelaNegociacao(tabela.id, { generalidades, data_inicio_vigencia: pacote.vigencia || null });
  } catch (e) {
    // Nao deixa negociacao pela metade.
    await excluirTabelaNegociacao(tabela.id).catch(() => {});
    throw e;
  }
  return tabela;
}

// Localiza o alvo e informa se a operação cria ou substitui a tabela principal.
export async function situacaoNoCadastro(pacote) {
  const t = await localizarTransportadoraOficialDb(pacote.transportadora);
  if (!t) return { ok: false, motivo: 'A transportadora ainda não está no cadastro. Cadastre-a (com CNPJ) ou envie para Negociações.' };
  const origens = (await listarOrigensOficiaisTransportadoraDb(t.id)).filter((o) => semAcento(o.cidade) === semAcento(pacote.origem) && (/\+|AMBOS/.test(o.canal) ? 'AMBOS' : o.canal) === pacote.canal);
  if (origens.length !== 1) return { ok: false, motivo: origens.length ? `${t.nome} tem ${origens.length} cadastros iguais de ${pacote.origem} ${pacote.canal}. Unifique antes.` : `${t.nome} não tem a origem ${pacote.origem} no canal ${pacote.canal}. Crie a origem ou envie para Negociações.` };
  const existentes = await Promise.all(['rotas', 'cotacoes', 'taxas_especiais'].map((tabela) => linhas(tabela, 'origem_id', origens[0].id, 1)));
  return { ok: true, transportadora: t, origem: origens[0], modo: existentes.some((x) => x.length) ? 'SUBSTITUIR' : 'CRIAR' };
}

const GEN_DB = { incideIcms: 'incide_icms', aliquotaIcms: 'aliquota_icms', adValorem: 'ad_valorem', adValoremMinimo: 'ad_valorem_minimo', pedagio: 'pedagio', gris: 'gris', grisMinimo: 'gris_minimo', tas: 'tas', ctrc: 'ctrc', cubagem: 'cubagem', tipoCalculo: 'tipo_calculo', observacoes: 'observacoes', freteMinimo: 'frete_minimo', regraCalculo: 'regra_calculo', taxaEmergencial: 'taxa_emergencial' };
export async function cadastrarNaTransportadora({ pacote, perguntaNumero = null, executadoPor = 'ADA' }) {
  if (!pacote.rotas.length || !pacote.cotacoes.length) throw new Error('Para cadastrar direto preciso de rotas e preços.');
  validarPacoteAmd(pacote);
  if (pacote.rotas.some((x) => !/^\d{7}$/.test(String(x.ibgeDestino)))) throw new Error('Há rotas sem IBGE de 7 dígitos no arquivo da ADA.');
  const s = await situacaoNoCadastro(pacote);
  if (!s.ok) throw new Error(s.motivo);
  const [[t], [o], gens, rotasAntes, cotacoesAntes, taxasAntes] = await Promise.all([linhas('transportadoras', 'id', s.transportadora.id), linhas('origens', 'id', s.origem.id), linhas('generalidades', 'origem_id', s.origem.id), todasLinhas('rotas', s.origem.id), todasLinhas('cotacoes', s.origem.id), todasLinhas('taxas_especiais', s.origem.id)]);
  const g = gens.find((x) => !x.grupo_tabela_alternativa) || {};
  const atual = Object.fromEntries(Object.entries(GEN_DB).map(([k, db]) => [k, g[db] ?? undefined]));
  // Repassa todos os campos atuais: salvarSecaoDb regrava a linha da transportadora e da origem.
  const alvo = {
    id: t.id, nome: t.nome, status: t.status, cnpj: t.cnpj, cnpjRaiz: t.cnpj_raiz, tde: t.tde, tdeCnpjs: t.tde_cnpjs,
    origens: [{ id: o.id, cidade: o.cidade, canal: o.canal, status: o.status, codigoCentro: o.codigo_centro, cnpj: o.cnpj, cnpjRaiz: o.cnpj_raiz, validado: false, generalidades: generalidadesDoPacote(pacote, atual), rotas: pacote.rotas.map((r) => ({ ...r, nomeRota: r.nomeRota || r.cotacao })), cotacoes: pacote.cotacoes, taxasEspeciais: pacote.taxas }],
  };
  const backup = { tipo: 'ADA_TABELA_FRETE', origem_id: o.id, transportadora: t.nome, pedido_numero: perguntaNumero, executado_por: executadoPor, criado_em: new Date().toISOString(), rotas: rotasAntes, cotacoes: cotacoesAntes, taxas_especiais: taxasAntes, generalidades: gens };
  const chaveBackup = `ada-tabela-${o.id}-${Date.now()}`;
  const { error: erroBackup } = await getSupabaseClient().from('cadastros_snapshot').insert({ chave: chaveBackup, payload: backup });
  if (erroBackup) throw new Error(`Não alterei o cadastro porque não consegui guardar o backup: ${erroBackup.message}`);

  try {
    if (s.modo === 'SUBSTITUIR') {
      for (const tabela of ['taxas_especiais', 'cotacoes', 'rotas']) {
        // Só substitui a tabela principal; alternativas continuam intactas.
        // eslint-disable-next-line no-await-in-loop
        const { error } = await getSupabaseClient().from(tabela).delete().eq('origem_id', o.id).is('grupo_tabela_alternativa', null);
        if (error) throw new Error(`${tabela}: ${error.message}`);
      }
    }
    await salvarSecaoDb([alvo], ['rotas', 'cotacoes', 'taxas', ...(pacote.informadas?.length ? ['generalidades'] : [])]);
    const conferido = await validarEspelho(o.id, pacote);
    return { transportadora: t.nome, ...conferido, modo: s.modo, backup: chaveBackup };
  } catch (e) {
    // Recuperação automática da tabela principal anterior; grupos alternativos não foram tocados.
    for (const tabela of ['taxas_especiais', 'cotacoes', 'rotas']) {
      // eslint-disable-next-line no-await-in-loop
      await getSupabaseClient().from(tabela).delete().eq('origem_id', o.id).is('grupo_tabela_alternativa', null);
    }
    const restaurar = async (tabela, rows) => { if (rows.length) { const { error } = await getSupabaseClient().from(tabela).upsert(rows, { onConflict: 'id' }); if (error) throw error; } };
    await restaurar('rotas', rotasAntes.filter(principal));
    await restaurar('cotacoes', cotacoesAntes.filter(principal));
    await restaurar('taxas_especiais', taxasAntes.filter(principal));
    throw new Error(`${e.message} A tabela anterior foi restaurada automaticamente; backup ${chaveBackup}.`);
  }
}
