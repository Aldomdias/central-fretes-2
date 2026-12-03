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

// Cadastro direto so em origem vazia: substituir tabela vigente passa por Negociacoes (gestao e vigencia).
export async function situacaoNoCadastro(pacote) {
  const t = await localizarTransportadoraOficialDb(pacote.transportadora);
  if (!t) return { ok: false, motivo: 'A transportadora ainda não está no cadastro. Cadastre-a (com CNPJ) ou envie para Negociações.' };
  const origens = (await listarOrigensOficiaisTransportadoraDb(t.id)).filter((o) => semAcento(o.cidade) === semAcento(pacote.origem) && (/\+|AMBOS/.test(o.canal) ? 'AMBOS' : o.canal) === pacote.canal);
  if (origens.length !== 1) return { ok: false, motivo: origens.length ? `${t.nome} tem ${origens.length} cadastros iguais de ${pacote.origem} ${pacote.canal}. Unifique antes.` : `${t.nome} não tem a origem ${pacote.origem} no canal ${pacote.canal}. Crie a origem ou envie para Negociações.` };
  for (const tabela of ['rotas', 'cotacoes', 'taxas_especiais']) {
    // eslint-disable-next-line no-await-in-loop
    if ((await linhas(tabela, 'origem_id', origens[0].id, 1)).length) return { ok: false, motivo: `${t.nome} · ${pacote.origem} · ${pacote.canal} já tem tabela cadastrada. Para substituir, envie para Negociações.` };
  }
  return { ok: true, transportadora: t, origem: origens[0] };
}

const GEN_DB = { incideIcms: 'incide_icms', aliquotaIcms: 'aliquota_icms', adValorem: 'ad_valorem', adValoremMinimo: 'ad_valorem_minimo', pedagio: 'pedagio', gris: 'gris', grisMinimo: 'gris_minimo', tas: 'tas', ctrc: 'ctrc', cubagem: 'cubagem', tipoCalculo: 'tipo_calculo', observacoes: 'observacoes', freteMinimo: 'frete_minimo', regraCalculo: 'regra_calculo', taxaEmergencial: 'taxa_emergencial' };
export async function cadastrarNaTransportadora({ pacote }) {
  if (!pacote.rotas.length || !pacote.cotacoes.length) throw new Error('Para cadastrar direto preciso de rotas e preços.');
  validarPacoteAmd(pacote);
  if (pacote.rotas.some((x) => !/^\d{7}$/.test(String(x.ibgeDestino)))) throw new Error('Há rotas sem IBGE de 7 dígitos no arquivo da ADA.');
  const s = await situacaoNoCadastro(pacote);
  if (!s.ok) throw new Error(s.motivo);
  const [[t], [o], gens] = await Promise.all([linhas('transportadoras', 'id', s.transportadora.id), linhas('origens', 'id', s.origem.id), linhas('generalidades', 'origem_id', s.origem.id)]);
  const g = gens.find((x) => !x.grupo_tabela_alternativa) || {};
  const atual = Object.fromEntries(Object.entries(GEN_DB).map(([k, db]) => [k, g[db] ?? undefined]));
  // Repassa todos os campos atuais: salvarSecaoDb regrava a linha da transportadora e da origem.
  const alvo = {
    id: t.id, nome: t.nome, status: t.status, cnpj: t.cnpj, cnpjRaiz: t.cnpj_raiz, tde: t.tde, tdeCnpjs: t.tde_cnpjs,
    origens: [{ id: o.id, cidade: o.cidade, canal: o.canal, status: o.status, codigoCentro: o.codigo_centro, cnpj: o.cnpj, cnpjRaiz: o.cnpj_raiz, validado: false, generalidades: generalidadesDoPacote(pacote, atual), rotas: pacote.rotas, cotacoes: pacote.cotacoes, taxasEspeciais: pacote.taxas }],
  };
  await salvarSecaoDb([alvo], ['rotas', 'cotacoes', 'taxas', ...(pacote.informadas?.length ? ['generalidades'] : [])]);
  // Confere o que ficou gravado.
  const contar = async (tabela) => { const { count, error } = await getSupabaseClient().from(tabela).select('id', { count: 'exact', head: true }).eq('origem_id', o.id); if (error) throw new Error(error.message); return count; };
  const [r, c, x] = await Promise.all(['rotas', 'cotacoes', 'taxas_especiais'].map(contar));
  if (r !== pacote.rotas.length || c !== pacote.cotacoes.length || x !== pacote.taxas.length) throw new Error(`Gravou, mas a contagem não bate (rotas ${r}/${pacote.rotas.length}, preços ${c}/${pacote.cotacoes.length}, taxas ${x}/${pacote.taxas.length}). Confira a origem na tela de Transportadoras.`);
  return { transportadora: t.nome, rotas: r, cotacoes: c, taxas: x };
}
