import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { normalizarContaSap } from '../utils/sapFbl1n';

// De-para codigo do fornecedor no SAP (Conta) -> CNPJ, para ler a FBL1N (que nao traz o CNPJ).
// Fontes: a importacao do relatorio SAPUI5 (traz conta e CNPJ juntos), a exportacao da LFA1 pelo robo
// e, enquanto a tabela nao existir ou nao tiver a conta, as partidas de CT-e ja gravadas.
const TABELA = 'sap_fornecedores_cnpj';
const LOTE = 200;

const tabelaAusente = (mensagem = '') => /relation .* does not exist|could not find the table|schema cache|42P01|PGRST205/i.test(String(mensagem));

async function buscarNaTabela(client, contas) {
  const mapa = new Map();
  for (let i = 0; i < contas.length; i += LOTE) {
    const { data, error } = await client.from(TABELA).select('codigo_fornecedor,cnpj,nome').in('codigo_fornecedor', contas.slice(i, i + LOTE));
    if (error) {
      if (tabelaAusente(error.message)) return { mapa, tabela: false };
      throw new Error(`Erro ao ler o de-para de fornecedores SAP: ${error.message}`);
    }
    (data || []).forEach((r) => mapa.set(normalizarContaSap(r.codigo_fornecedor), { cnpj: r.cnpj, nome: r.nome }));
  }
  return { mapa, tabela: true };
}

// Reserva: uma partida de CT-e qualquer daquela conta (indice por codigo nao existe; e uma consulta por conta).
async function buscarNasPartidas(client, contas) {
  const mapa = new Map();
  for (let i = 0; i < contas.length; i += 10) {
    const lote = contas.slice(i, i + 10);
    const respostas = await Promise.all(lote.map((conta) => client.from('ctes_lancamentos_sap')
      .select('codigo_fornecedor,cnpj_emitente,fornecedor').eq('codigo_fornecedor', conta).limit(1)));
    respostas.forEach(({ data }) => {
      const r = data?.[0];
      if (r?.cnpj_emitente) mapa.set(normalizarContaSap(r.codigo_fornecedor), { cnpj: r.cnpj_emitente, nome: r.fornecedor });
    });
  }
  return mapa;
}

export async function carregarDeParaFornecedoresSap(contas = []) {
  const lista = [...new Set(contas.map(normalizarContaSap).filter(Boolean))];
  if (!isSupabaseConfigured() || !lista.length) return new Map();
  const client = getSupabaseClient();
  const { mapa, tabela } = await buscarNaTabela(client, lista);
  const faltam = lista.filter((c) => !mapa.has(c));
  if (faltam.length) {
    const reserva = await buscarNasPartidas(client, faltam);
    reserva.forEach((v, k) => mapa.set(k, v));
    // Guarda o que achou nas partidas: na proxima rodada sai direto da tabela.
    if (tabela && reserva.size) {
      await salvarDeParaFornecedoresSap([...reserva].map(([codigo, v]) => ({ codigo_fornecedor: codigo, cnpj: v.cnpj, nome: v.nome })), 'PARTIDAS_CTE')
        .catch((e) => console.warn('[De-para SAP]', e?.message || e));
    }
  }
  return mapa;
}

// origem: SAPUI5 (relatorio do Fiori), LFA1 (robo) ou PARTIDAS_CTE.
export async function salvarDeParaFornecedoresSap(lista = [], origem = 'SAPUI5') {
  if (!isSupabaseConfigured() || !lista.length) return { salvos: 0 };
  const client = getSupabaseClient();
  const agora = new Date().toISOString();
  const linhas = lista.map((r) => ({ ...r, origem, atualizado_em: agora }));
  for (let i = 0; i < linhas.length; i += 500) {
    const { error } = await client.from(TABELA).upsert(linhas.slice(i, i + 500), { onConflict: 'codigo_fornecedor' });
    if (error) {
      if (tabelaAusente(error.message)) return { salvos: 0, tabelaAusente: true };
      throw new Error(`Erro ao gravar o de-para de fornecedores SAP: ${error.message}`);
    }
  }
  return { salvos: linhas.length };
}
