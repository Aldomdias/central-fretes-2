// Conferencia "faturas recebidas por e-mail x faturas integradas na AMD".
// Usado pelo script da IA (scripts/conferencia-faturas-email.mjs) e pela tela Robos > Faturas do e-mail x AMD.
// Casamento: numero da fatura (com e sem zeros a esquerda) + raiz do CNPJ; sem CNPJ, numero + nome parecido.
// Auditor: o da fatura na AMD; se nao integrou, o da carteira (auditoria_carteiras) da transportadora.

const norm = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const digitos = (v) => String(v ?? '').replace(/\D+/g, '');
const PALAVRAS_GENERICAS = new Set(['LTDA', 'EIRELI', 'EPP', 'ME', 'SA', 'S', 'A', 'DE', 'DA', 'DO', 'E', 'TRANSPORTES', 'TRANSPORTE', 'LOGISTICA', 'LOG', 'TRANSPORTADORA', 'CARGAS', 'EXPRESS', 'EXPRESSO']);
const palavrasNome = (v) => norm(v).split(' ').filter((p) => p.length > 1 && !PALAVRAS_GENERICAS.has(p));
const nomesParecidos = (a, b) => {
  const pa = palavrasNome(a);
  const pb = new Set(palavrasNome(b));
  return pa.length > 0 && pa.some((p) => pb.has(p));
};

export const STATUS_CONFERENCIA = {
  NAO_INTEGRADA: { label: 'Não integrada', cor: '#c53030' },
  VALOR_DIVERGENTE: { label: 'Valor diferente', cor: '#c05621' },
  INTEGRADA: { label: 'Integrada', cor: '#2f855a' },
  IGNORADA: { label: 'Tratada / ignorar', cor: '#718096' },
};

export function numeroSemZeros(numero) {
  const t = String(numero ?? '').trim().replace(/\s+/g, '');
  return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t.toUpperCase();
}

function dataIso(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString();
  const t = String(v).trim();
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) return new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 12) + 3, Number(m[5] || 0))).toISOString();
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) { const d = new Date(t.length > 10 ? t : `${t}T12:00:00-03:00`); return Number.isNaN(d.getTime()) ? null : d.toISOString(); }
  return null;
}

function numeroBr(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  let t = String(v).replace(/[R$\s]/g, '');
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// Aceita os nomes de coluna mais comuns (CSV/planilha/JSON escritos pela IA).
const pegar = (linha, nomes) => {
  const chaves = Object.keys(linha);
  for (const n of nomes) {
    const k = chaves.find((c) => norm(c).replace(/ /g, '_') === n);
    if (k !== undefined && linha[k] !== '' && linha[k] !== null && linha[k] !== undefined) return linha[k];
  }
  return '';
};

export function normalizarLinhaEmail(linha = {}) {
  const numero = String(pegar(linha, ['NUMERO_FATURA', 'NUMERO', 'FATURA', 'N_FATURA', 'NUM_FATURA', 'DOCUMENTO'])).trim();
  const cnpj = digitos(pegar(linha, ['CNPJ', 'CNPJ_TRANSPORTADORA', 'CNPJ_EMITENTE']));
  const caixaBruta = norm(pegar(linha, ['CAIXA', 'EMAIL_CAIXA', 'MAILBOX']));
  return {
    recebido_em: dataIso(pegar(linha, ['RECEBIDO_EM', 'DATA_EMAIL', 'DATA_RECEBIMENTO', 'DATA', 'RECEBIDO'])),
    caixa: /EDI/.test(caixaBruta) ? 'EDI' : /FATURA/.test(caixaBruta) ? 'FATURAS' : (caixaBruta || null),
    tipo: norm(pegar(linha, ['TIPO', 'TIPO_DOCUMENTO'])) || 'FATURA',
    remetente: String(pegar(linha, ['REMETENTE', 'DE', 'FROM', 'EMAIL_REMETENTE'])).trim() || null,
    assunto: String(pegar(linha, ['ASSUNTO', 'SUBJECT'])).trim().slice(0, 300) || null,
    transportadora_email: String(pegar(linha, ['TRANSPORTADORA', 'EMITENTE', 'RAZAO_SOCIAL', 'NOME'])).trim() || null,
    cnpj: cnpj || null,
    cnpj_raiz: cnpj.length >= 8 ? cnpj.slice(0, 8) : null,
    numero_fatura: numero,
    valor: numeroBr(pegar(linha, ['VALOR', 'VALOR_FATURA', 'VALOR_TOTAL'])),
    vencimento: (dataIso(pegar(linha, ['VENCIMENTO', 'DATA_VENCIMENTO'])) || '').slice(0, 10) || null,
    observacao: String(pegar(linha, ['OBSERVACAO', 'OBS', 'NOTA'])).trim() || null,
  };
}

export function chaveConferencia(l) {
  return `${l.cnpj_raiz || norm(l.transportadora_email).slice(0, 40) || 'SEM'}:${numeroSemZeros(l.numero_fatura)}`;
}

// Janela de datas a conferir (datas de Brasilia, AAAA-MM-DD): termina "defasagem" dias antes do dia da execucao e
// comeca no dia seguinte ao fim da ultima janela (segunda-feira cobre o fim de semana). No maximo 10 dias.
export function janelaConferencia(hojeIso, ultimaFimIso = null, defasagem = 2) {
  const dia = (iso, d) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + d * 86400000).toISOString().slice(0, 10);
  const fim = dia(hojeIso, -Number(defasagem || 2));
  let inicio = ultimaFimIso ? dia(ultimaFimIso, 1) : fim;
  if (inicio > fim) inicio = fim;
  const limite = dia(fim, -9);
  if (inicio < limite) inicio = limite;
  return { inicio, fim };
}

export const hojeBrasilia = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

async function lotes(lista, tamanho, fn) {
  const out = [];
  for (let i = 0; i < lista.length; i += tamanho) out.push(...(await fn(lista.slice(i, i + tamanho)))); // eslint-disable-line no-await-in-loop
  return out;
}

// Confere as linhas contra a AMD. Devolve as linhas com status, fatura_id, transportadora_amd, valor_amd, auditor.
export async function conferirLinhas(db, linhas) {
  const validas = linhas.filter((l) => l.numero_fatura);
  const variantes = [...new Set(validas.flatMap((l) => {
    const n = String(l.numero_fatura).trim();
    const s = numeroSemZeros(n);
    return [n, s, s.padStart(6, '0'), s.padStart(9, '0')];
  }))];
  const faturas = await lotes(variantes, 150, async (lote) => {
    const { data, error } = await db.from('faturas')
      .select('id,numero_fatura,transportadora,cnpj_transportadora,cnpj_raiz_transportadora,valor_fatura,created_at,status,auditor_nome,auditor_email')
      .in('numero_fatura', lote).limit(5000);
    if (error) throw new Error(`faturas: ${error.message}`);
    return data || [];
  });
  const porNumero = new Map();
  faturas.forEach((f) => {
    const k = numeroSemZeros(f.numero_fatura);
    porNumero.set(k, [...(porNumero.get(k) || []), f]);
  });

  // Nome da transportadora na AMD pela raiz do CNPJ (para achar o auditor das nao integradas).
  const raizes = [...new Set(validas.map((l) => l.cnpj_raiz).filter(Boolean))];
  const nomePorRaiz = new Map();
  await lotes(raizes, 100, async (lote) => {
    const { data } = await db.from('faturas').select('transportadora,cnpj_raiz_transportadora').in('cnpj_raiz_transportadora', lote).order('created_at', { ascending: false }).limit(2000);
    (data || []).forEach((f) => { if (!nomePorRaiz.has(f.cnpj_raiz_transportadora)) nomePorRaiz.set(f.cnpj_raiz_transportadora, f.transportadora); });
    const faltam = lote.filter((r) => !nomePorRaiz.has(r));
    if (faltam.length) {
      const { data: cn } = await db.from('transportadora_cnpjs').select('cnpj_raiz,transportadora_id').in('cnpj_raiz', faltam).limit(2000);
      const ids = [...new Set((cn || []).map((c) => c.transportadora_id).filter(Boolean))];
      if (ids.length) {
        const { data: tr } = await db.from('transportadoras').select('id,nome').in('id', ids);
        const nomeId = new Map((tr || []).map((t) => [t.id, t.nome]));
        (cn || []).forEach((c) => { if (!nomePorRaiz.has(c.cnpj_raiz) && nomeId.get(c.transportadora_id)) nomePorRaiz.set(c.cnpj_raiz, nomeId.get(c.transportadora_id)); });
      }
    }
    return [];
  });

  const { data: carteiras } = await db.from('auditoria_carteiras').select('transportadora,auditor_nome,auditor_email,ativo').limit(5000);
  const carteiraPorNome = new Map((carteiras || []).filter((c) => c.ativo !== false).map((c) => [norm(c.transportadora), c]));
  const acharCarteira = (nome) => {
    if (!nome) return null;
    const exata = carteiraPorNome.get(norm(nome));
    if (exata) return exata;
    for (const [k, c] of carteiraPorNome) if (nomesParecidos(nome, k)) return c;
    return null;
  };

  return linhas.map((l) => {
    const candidatos = porNumero.get(numeroSemZeros(l.numero_fatura)) || [];
    const fat = l.cnpj_raiz
      ? candidatos.find((f) => f.cnpj_raiz_transportadora === l.cnpj_raiz || digitos(f.cnpj_transportadora).startsWith(l.cnpj_raiz))
      : candidatos.find((f) => nomesParecidos(l.transportadora_email, f.transportadora));
    const nomeAmd = fat?.transportadora || (l.cnpj_raiz && nomePorRaiz.get(l.cnpj_raiz)) || null;
    const cart = acharCarteira(nomeAmd) || acharCarteira(l.transportadora_email);
    let status = 'NAO_INTEGRADA';
    if (fat) status = l.valor != null && fat.valor_fatura != null && Math.abs(Number(l.valor) - Number(fat.valor_fatura)) > 0.05 ? 'VALOR_DIVERGENTE' : 'INTEGRADA';
    return {
      ...l,
      chave: chaveConferencia(l),
      status,
      fatura_id: fat?.id || null,
      transportadora_amd: nomeAmd,
      valor_amd: fat?.valor_fatura ?? null,
      integrada_em: fat?.created_at || null,
      auditor_nome: fat?.auditor_nome || cart?.auditor_nome || null,
      auditor_email: fat?.auditor_email || cart?.auditor_email || null,
      conferido_em: new Date().toISOString(),
    };
  });
}

// Reconfere o que ainda esta pendente (pode ter sido importado depois). Devolve quantas viraram integradas.
export async function reconferirPendentes(db) {
  const { data, error } = await db.from('conferencia_faturas_email').select('*').in('status', ['NAO_INTEGRADA', 'VALOR_DIVERGENTE']).limit(5000);
  if (error) throw new Error(error.message);
  if (!data?.length) return { conferidas: 0, integradas: 0 };
  const novas = await conferirLinhas(db, data);
  let integradas = 0;
  for (const n of novas) {
    const antes = data.find((d) => d.id === n.id);
    if (n.status === antes.status && n.fatura_id === antes.fatura_id && n.auditor_email === antes.auditor_email) continue;
    if (n.status === 'INTEGRADA') integradas += 1;
    // eslint-disable-next-line no-await-in-loop
    await db.from('conferencia_faturas_email').update({
      status: n.status, fatura_id: n.fatura_id, transportadora_amd: n.transportadora_amd, valor_amd: n.valor_amd, integrada_em: n.integrada_em,
      auditor_nome: n.auditor_nome, auditor_email: n.auditor_email, conferido_em: n.conferido_em,
    }).eq('id', n.id);
  }
  return { conferidas: data.length, integradas };
}
