import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { carregarEntregasAprovadas } from './entregaPortalService';
import { carregarBaixasAprovadas } from './baixaEntregaService';

// Status de entrega dos CT-es da auditoria, lido do tracking (tracking_rows).
// Regra de pagamento: fatura só é liberada quando TODOS os CT-es estão entregues.
export const STATUS_ENTREGA = {
  ENTREGUE: 'ENTREGUE',
  NAO_ENTREGUE: 'NAO_ENTREGUE', // achado no tracking, sem data de entrega
  SEM_TRACKING: 'SEM_TRACKING', // não achado no tracking
};

// Comprovante enviado pela transportadora (portal) e aprovado pelo auditor conta como entregue.
export const ORIGEM_COMPROVANTE = 'COMPROVANTE';
// Baixa em massa por planilha, aprovada pela gestao.
export const ORIGEM_BAIXA_MANUAL = 'BAIXA_MANUAL';
// NF entregue informada pela API do Transporte (tabela nfs_entregues_transporte).
export const ORIGEM_API_TRANSPORTE = 'API_TRANSPORTE';

export const ROTULO_ENTREGA = {
  ENTREGUE: 'Entregue',
  NAO_ENTREGUE: 'Não entregue',
  SEM_TRACKING: 'Sem tracking',
};

const LOTE = 150;
const soDigitos = (v) => String(v || '').replace(/\D/g, '');

function parseDetalhes(d) {
  if (!d) return {};
  if (typeof d === 'object') return d;
  try { return JSON.parse(d); } catch { return {}; }
}

export function chaveNfeDoRegistro(r = {}) {
  const det = parseDetalhes(r.detalhes_calculo);
  const candidatos = [r.chave_nfe_manual, r.chave_nf_manual, r.chave_nfe, r.chaveNfe, r.chave_nf, det.chave_nfe, det.chaveNfe, det.chave_nf];
  return candidatos.map(soDigitos).find((v) => v.length === 44) || '';
}

export function chaveEntregaRegistro(r = {}) {
  return soDigitos(r.chave_cte) || String(r.numero_cte || '');
}

async function consultar(campo, valores) {
  const supabase = getSupabaseClient();
  const saida = [];
  for (let i = 0; i < valores.length; i += LOTE) {
    const parte = valores.slice(i, i + LOTE);
    const { data, error } = await supabase.from('tracking_rows')
      .select('chave_cte,chave_nfe,data_entrega')
      .in(campo, parte)
      .limit(2000);
    if (error) throw new Error(error.message);
    saida.push(...(data || []));
  }
  return saida;
}

/**
 * Recebe registros da auditoria e devolve Map(chaveEntregaRegistro -> {status, dataEntrega}).
 * Casa primeiro pela chave do CT-e; o que sobrar, pela chave da NF.
 */
export async function buscarStatusEntregaCtes(registros = []) {
  const resultado = new Map();
  if (!isSupabaseConfigured() || !registros.length) return resultado;

  const porCte = new Map();
  const porNfe = new Map();
  for (const r of registros) {
    const id = chaveEntregaRegistro(r);
    if (!id) continue;
    const cte = soDigitos(r.chave_cte);
    if (cte.length === 44) porCte.set(cte, id);
    const nfe = chaveNfeDoRegistro(r);
    if (nfe) porNfe.set(nfe, id);
    resultado.set(id, { status: STATUS_ENTREGA.SEM_TRACKING, dataEntrega: null });
  }

  const aplicar = (id, linha) => {
    const atual = resultado.get(id);
    if (atual?.status === STATUS_ENTREGA.ENTREGUE) return;
    resultado.set(id, linha.data_entrega
      ? { status: STATUS_ENTREGA.ENTREGUE, dataEntrega: linha.data_entrega }
      : { status: STATUS_ENTREGA.NAO_ENTREGUE, dataEntrega: null });
  };

  const linhasCte = await consultar('chave_cte', [...porCte.keys()]);
  for (const l of linhasCte) {
    const id = porCte.get(soDigitos(l.chave_cte));
    if (id) aplicar(id, l);
  }

  const nfesPendentes = [...porNfe.entries()]
    .filter(([, id]) => resultado.get(id)?.status !== STATUS_ENTREGA.ENTREGUE)
    .map(([nfe]) => nfe);
  if (nfesPendentes.length) {
    const linhasNfe = await consultar('chave_nfe', nfesPendentes);
    for (const l of linhasNfe) {
      const id = porNfe.get(soDigitos(l.chave_nfe));
      if (id) aplicar(id, l);
    }
  }
  // API do Transporte (NFs entregues, sincronizada pelo cron /api/sync-nfs-entregues): casa pela chave da NF.
  const nfesSemEntrega = [...porNfe.entries()]
    .filter(([, id]) => resultado.get(id)?.status !== STATUS_ENTREGA.ENTREGUE)
    .map(([nfe]) => nfe);
  if (nfesSemEntrega.length) {
    try {
      const supabase = getSupabaseClient();
      for (let i = 0; i < nfesSemEntrega.length; i += LOTE) {
        const { data, error } = await supabase.from('nfs_entregues_transporte')
          .select('chave_nf,data_entrega')
          .in('chave_nf', nfesSemEntrega.slice(i, i + LOTE))
          .not('data_entrega', 'is', null);
        if (error) throw error;
        (data || []).forEach((l) => {
          const id = porNfe.get(soDigitos(l.chave_nf));
          if (id) resultado.set(id, { status: STATUS_ENTREGA.ENTREGUE, dataEntrega: l.data_entrega, origem: ORIGEM_API_TRANSPORTE });
        });
      }
    } catch (error) {
      console.warn('[Entrega] API do Transporte indisponivel.', error?.message || error);
    }
  }
  // Comprovante aprovado pelo auditor vale como entrega mesmo sem data no tracking.
  const pendentes = [...resultado.entries()].filter(([, v]) => v.status !== STATUS_ENTREGA.ENTREGUE).map(([id]) => id);
  if (pendentes.length) {
    const aprovadas = await carregarEntregasAprovadas(pendentes);
    aprovadas.forEach((linha, id) => {
      resultado.set(id, { status: STATUS_ENTREGA.ENTREGUE, dataEntrega: linha.validado_em || null, origem: ORIGEM_COMPROVANTE });
    });
  }
  // Baixa em massa (planilha) aprovada pela gestao tambem vale como entrega.
  const aindaPendentes = [...resultado.entries()].filter(([, v]) => v.status !== STATUS_ENTREGA.ENTREGUE).map(([id]) => id);
  if (aindaPendentes.length) {
    const baixas = await carregarBaixasAprovadas(aindaPendentes);
    baixas.forEach((linha, id) => {
      resultado.set(id, { status: STATUS_ENTREGA.ENTREGUE, dataEntrega: linha.data_entrega || linha.decidido_em || null, origem: ORIGEM_BAIXA_MANUAL });
    });
    // Baixa feita quando a linha da fatura so tinha o NUMERO do CT-e (sem chave) fica gravada pelo numero; depois a
    // chave e vinculada pela base e o CT-e passa a ser procurado pela chave. Tenta tambem pelo numero, mas so vale
    // baixa da MESMA fatura (numero de CT-e se repete entre transportadoras).
    const porNumero = new Map();
    registros.forEach((r) => {
      const id = chaveEntregaRegistro(r);
      const numero = String(r.numero_cte || '').trim();
      if (id && numero && numero !== id && r.fatura_id && resultado.get(id)?.status !== STATUS_ENTREGA.ENTREGUE) {
        porNumero.set(numero, [...(porNumero.get(numero) || []), { id, faturaId: String(r.fatura_id) }]);
      }
    });
    if (porNumero.size) {
      const baixasNumero = await carregarBaixasAprovadas([...porNumero.keys()]);
      baixasNumero.forEach((linha, numero) => {
        (porNumero.get(numero) || []).filter((alvo) => alvo.faturaId === String(linha.fatura_id || '')).forEach(({ id }) => {
          resultado.set(id, { status: STATUS_ENTREGA.ENTREGUE, dataEntrega: linha.data_entrega || linha.decidido_em || null, origem: ORIGEM_BAIXA_MANUAL });
        });
      });
    }
  }
  return resultado;
}

/** Agrupa por fatura: total, entregues, pendentes e se está liberada para pagamento. */
export function resumirEntregaPorFatura(registros = [], statusPorChave = new Map()) {
  const faturas = new Map();
  for (const r of registros) {
    if (!r.tem_fatura) continue;
    const numeros = (r.numeros_fatura || []).length ? r.numeros_fatura : ['(sem número)'];
    const st = statusPorChave.get(chaveEntregaRegistro(r))?.status;
    for (const numero of numeros) {
      const chave = `${r.transportadora || ''}|${numero}`;
      if (!faturas.has(chave)) faturas.set(chave, { fatura: numero, transportadora: r.transportadora || '—', total: 0, entregues: 0, pendentes: [], carregando: 0, valor: 0 });
      const f = faturas.get(chave);
      f.total += 1;
      f.valor += Number(r.valor_cte || 0);
      if (!st) f.carregando += 1;
      else if (st === STATUS_ENTREGA.ENTREGUE) f.entregues += 1;
      else f.pendentes.push(r.numero_cte || r.chave_cte);
    }
  }
  return [...faturas.values()]
    .map((f) => ({ ...f, liberada: f.carregando === 0 && f.pendentes.length === 0 }))
    .sort((a, b) => (a.liberada - b.liberada) || (b.pendentes.length - a.pendentes.length));
}

/** Chave da NF de cada CT-e pelo tracking: Map(chave_cte -> chave_nfe de 44 digitos). Falha = mapa vazio. */
export async function buscarChavesNfeTracking(chavesCte = []) {
  const mapa = new Map();
  const unicas = [...new Set(chavesCte.map(soDigitos).filter((c) => c.length === 44))];
  if (!isSupabaseConfigured() || !unicas.length) return mapa;
  try {
    const supabase = getSupabaseClient();
    for (let i = 0; i < unicas.length; i += LOTE) {
      const { data, error } = await supabase.from('tracking_rows')
        .select('chave_cte,chave_nfe')
        .in('chave_cte', unicas.slice(i, i + LOTE))
        .limit(2000);
      if (error) throw error;
      (data || []).forEach((l) => {
        const nfe = soDigitos(l.chave_nfe);
        if (nfe.length === 44 && !mapa.has(soDigitos(l.chave_cte))) mapa.set(soDigitos(l.chave_cte), nfe);
      });
    }
    // Fallback: busca na base de CT-es os que o tracking não cobriu.
    const faltando = unicas.filter((c) => !mapa.has(c));
    for (let i = 0; i < faltando.length; i += LOTE) {
      const { data, error } = await supabase.from('realizado_local_ctes')
        .select('chave_cte,chave_nfe')
        .in('chave_cte', faltando.slice(i, i + LOTE))
        .limit(2000);
      if (error) break;
      (data || []).forEach((l) => {
        const nfe = soDigitos(l.chave_nfe);
        if (nfe.length === 44 && !mapa.has(soDigitos(l.chave_cte))) mapa.set(soDigitos(l.chave_cte), nfe);
      });
    }
  } catch (error) {
    console.warn('[Chave NF] tracking indisponivel.', error?.message || error);
  }
  return mapa;
}
