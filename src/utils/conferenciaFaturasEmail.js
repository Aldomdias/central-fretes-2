// Conferencia "faturas recebidas por e-mail x faturas integradas na AMD".
// Usado pelo script da IA (scripts/conferencia-faturas-email.mjs) e pela tela Robos > Faturas do e-mail x AMD.
// Casamento: numero da fatura (com e sem zeros a esquerda) + raiz do CNPJ; sem CNPJ, numero + nome parecido.
// Auditor: o da fatura na AMD; se nao integrou, o da carteira (auditoria_carteiras) da transportadora.

const norm = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const digitos = (v) => String(v ?? '').replace(/\D+/g, '');
const PALAVRAS_GENERICAS = new Set(['LTDA', 'EIRELI', 'EPP', 'ME', 'SA', 'S', 'A', 'DE', 'DA', 'DO', 'E', 'TRANSPORTES', 'TRANSPORTE', 'LOGISTICA', 'LOG', 'TRANSPORTADORA', 'CARGAS', 'EXPRESS', 'EXPRESSO', 'RODOVIARIO', 'RODOVIARIOS', 'RODOVIARIA', 'TRANSP', 'CARGA']);
const palavrasNome = (v) => norm(v).split(' ').filter((p) => p.length > 1 && !PALAVRAS_GENERICAS.has(p));
const nomesParecidos = (a, b) => {
  const pa = palavrasNome(a);
  const pb = new Set(palavrasNome(b));
  return pa.length > 0 && pa.some((p) => pb.has(p));
};

// CNPJ lido do e-mail pertence a outra transportadora (o nome da AMD pelo CNPJ nao bate com o do e-mail): vale o e-mail.
export const cnpjDivergente = (l) => palavrasNome(l.transportadora_email).length > 0 && palavrasNome(l.transportadora_amd).length > 0
  && !nomesParecidos(l.transportadora_email, l.transportadora_amd);
export const nomeTransportadora = (l) => (cnpjDivergente(l) ? l.transportadora_email : l.transportadora_amd || l.transportadora_email) || '';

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
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30, 3) + v * 86400000).toISOString();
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
  let cnpj = digitos(pegar(linha, ['CNPJ', 'CNPJ_TRANSPORTADORA', 'CNPJ_EMITENTE']));
  if (cnpj.length >= 12 && cnpj.length < 14) cnpj = cnpj.padStart(14, '0'); // Excel numerico perde o zero a esquerda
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

// Janela de datas a conferir (datas de Brasilia, AAAA-MM-DD): so o dia anterior, para a leitura nao ficar pesada.
// Segunda-feira cobre sexta, sabado e domingo. Dia nao conferido NAO acumula: fica no pedido daquele dia.
export function janelaConferencia(hojeIso) {
  const dia = (d) => new Date(new Date(`${hojeIso}T12:00:00Z`).getTime() + d * 86400000);
  let volta = -1;
  while ([0, 6].includes(dia(volta).getUTCDay())) volta -= 1;
  return { inicio: dia(volta).toISOString().slice(0, 10), fim: dia(-1).toISOString().slice(0, 10) };
}

export const hojeBrasilia = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

async function lotes(lista, tamanho, fn) {
  const out = [];
  for (let i = 0; i < lista.length; i += tamanho) out.push(...(await fn(lista.slice(i, i + tamanho)))); // eslint-disable-line no-await-in-loop
  return out;
}

// Normaliza numero para match: strip sufixo de dígito verificador (-7, -AB) e zeros à esquerda.
// Permite casar "258696" (e-mail) com "0258696-7" (AMD).
const chaveNum = (v) => {
  const t = String(v ?? '').trim().replace(/\s+/g, '');
  const semCheck = t.replace(/-[A-Z0-9]{1,2}$/i, '');
  return /^\d+$/.test(semCheck) ? semCheck.replace(/^0+(?=\d)/, '') : t.toUpperCase();
};

// Numero da lista sem o sufixo apos o hifen (84254-1 -> 84254), para buscar o numero da AMD (sem sufixo).
const baseSemSufixo = (v) => String(v ?? '').trim().replace(/\s+/g, '').replace(/-[A-Z0-9]{1,2}$/i, '');

// Confere as linhas contra a AMD. Devolve as linhas com status, fatura_id, transportadora_amd, valor_amd, auditor.
export async function conferirLinhas(db, linhas) {
  const validas = linhas.filter((l) => l.numero_fatura);
  const variantes = [...new Set(validas.flatMap((l) => {
    const n = String(l.numero_fatura).trim();
    const s = numeroSemZeros(baseSemSufixo(n));
    if (!/^\d+$/.test(s)) return [n, s];
    // Versões com 1-3 zeros a esquerda para achar registros com zeros no AMD
    return [n, String(l.numero_fatura).trim() !== s ? numeroSemZeros(n) : s, s, ...Array.from({ length: 3 }, (_, i) => s.padStart(s.length + i + 1, '0'))];
  }))];
  const faturas = await lotes(variantes, 150, async (lote) => {
    const { data, error } = await db.from('faturas')
      .select('id,numero_fatura,transportadora,cnpj_transportadora,cnpj_raiz_transportadora,valor_fatura,created_at,status,auditor_nome,auditor_email')
      .in('numero_fatura', lote).limit(5000);
    if (error) throw new Error(`faturas: ${error.message}`);
    return data || [];
  });

  // Segunda busca para faturas com dígito verificador (ex.: "0258696-7"):
  // busca LIKE "0258696-%" para cada base padded não encontrada na query exata.
  const basesPadded = [...new Set(validas.flatMap((l) => {
    const s = numeroSemZeros(baseSemSufixo(l.numero_fatura));
    if (!/^\d+$/.test(s)) return [];
    return Array.from({ length: 3 }, (_, i) => s.padStart(s.length + i + 1, '0'));
  }))];
  if (basesPadded.length) {
    const idsJa = new Set(faturas.map((f) => f.id));
    const extra = await lotes(basesPadded, 30, async (lote) => {
      const { data } = await db.from('faturas')
        .select('id,numero_fatura,transportadora,cnpj_transportadora,cnpj_raiz_transportadora,valor_fatura,created_at,status,auditor_nome,auditor_email')
        .or(lote.map((p) => `numero_fatura.like.${p}-%`).join(','))
        .limit(2000);
      return (data || []).filter((f) => !idsJa.has(f.id));
    });
    faturas.push(...extra);
  }

  const porNumero = new Map();
  faturas.forEach((f) => {
    const k = chaveNum(f.numero_fatura);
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
    const candidatos = porNumero.get(chaveNum(l.numero_fatura)) || [];
    const porNome = () => candidatos.find((f) => nomesParecidos(l.transportadora_email, f.transportadora));
    let fat = l.cnpj_raiz
      ? candidatos.find((f) => f.cnpj_raiz_transportadora === l.cnpj_raiz || digitos(f.cnpj_transportadora).startsWith(l.cnpj_raiz))
      : porNome();
    // CNPJ de outra empresa: procura a fatura pelo numero + nome do e-mail.
    if (!fat && l.cnpj_raiz && cnpjDivergente({ ...l, transportadora_amd: nomePorRaiz.get(l.cnpj_raiz) })) fat = porNome();
    const nomeAmd = fat?.transportadora || (l.cnpj_raiz && nomePorRaiz.get(l.cnpj_raiz)) || null;
    const nomeCarteira = cnpjDivergente({ ...l, transportadora_amd: nomeAmd }) ? null : nomeAmd;
    const cart = carteiraPorNome.get(norm(nomeCarteira)) || carteiraPorNome.get(norm(l.transportadora_email)) || acharCarteira(nomeCarteira) || acharCarteira(l.transportadora_email);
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
    if (n.status === antes.status && n.fatura_id === antes.fatura_id && n.transportadora_amd === antes.transportadora_amd && n.auditor_email === antes.auditor_email) continue;
    if (n.status === 'INTEGRADA') integradas += 1;
    // eslint-disable-next-line no-await-in-loop
    await db.from('conferencia_faturas_email').update({
      status: n.status, fatura_id: n.fatura_id, transportadora_amd: n.transportadora_amd, valor_amd: n.valor_amd, integrada_em: n.integrada_em,
      auditor_nome: n.auditor_nome, auditor_email: n.auditor_email, conferido_em: n.conferido_em,
    }).eq('id', n.id);
  }
  return { conferidas: data.length, integradas };
}

// ---------------------------------------------------------------------------------------------------------------
// Entrega da lista (anexo na pergunta, upload no painel ou script local): le, confere com a AMD e grava a rodada.

export const ehTarefaConferencia = (p) => p?.categoria === 'TAREFA_FIXA' && p?.origem?.tarefa_id === 'CONFERENCIA_FATURAS_EMAIL';

// Janela escrita no texto da pergunta (--inicio AAAA-MM-DD --fim AAAA-MM-DD).
export function janelaDaPergunta(texto) {
  const m = String(texto || '').match(/--inicio\s+(\d{4}-\d{2}-\d{2})\s+--fim\s+(\d{4}-\d{2}-\d{2})/);
  return m ? { inicio: m[1], fim: m[2] } : null;
}

// Le CSV, XLSX ou JSON (ArrayBuffer/Uint8Array/Buffer). CSV fica como texto: datas dd/mm, zeros e CNPJ nao mudam.
export function lerListaFaturas(XLSX, conteudo, nome = '') {
  const bytes = conteudo instanceof Uint8Array ? conteudo : new Uint8Array(conteudo);
  const texto = () => {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
  };
  let brutas;
  if (/\.json$/i.test(nome)) {
    const j = JSON.parse(texto());
    brutas = Array.isArray(j) ? j : (j.faturas || j.linhas || []);
  } else {
    const wb = /\.(csv|txt)$/i.test(nome) ? XLSX.read(texto(), { type: 'string', raw: true }) : XLSX.read(bytes, { type: 'array' });
    brutas = wb.SheetNames.flatMap((aba) => XLSX.utils.sheet_to_json(wb.Sheets[aba], { defval: '', raw: true }));
  }
  return brutas.map(normalizarLinhaEmail).filter((l) => l.numero_fatura);
}

// Mesma fatura em varios e-mails (reenvio, fatura + DOCCOB): fica a primeira recepcao, tipos e caixas juntos.
export function consolidarLinhas(linhas) {
  const unicas = new Map();
  for (const linha of linhas) {
    const l = { ...linha, chave: chaveConferencia(linha) };
    const atual = unicas.get(l.chave);
    if (!atual) { unicas.set(l.chave, l); continue; }
    if (l.recebido_em && (!atual.recebido_em || l.recebido_em < atual.recebido_em)) { atual.recebido_em = l.recebido_em; atual.remetente = l.remetente; atual.assunto = l.assunto; }
    atual.tipo = [...new Set(`${atual.tipo},${l.tipo}`.split(',').filter(Boolean))].join(',');
    atual.caixa = [...new Set(`${atual.caixa || ''},${l.caixa || ''}`.split(',').filter(Boolean))].join(',');
    ['valor', 'vencimento', 'cnpj', 'cnpj_raiz', 'transportadora_email'].forEach((k) => { if (atual[k] == null && l[k] != null) atual[k] = l[k]; });
  }
  return [...unicas.values()];
}

export async function gravarConferencia(db, linhas, { inicio, fim, pergunta = null, caixas = [], executadoPor = 'IA (Claude)' }) {
  const unicas = consolidarLinhas(linhas.filter((l) => l.numero_fatura));
  if (!unicas.length) throw new Error('Nenhuma linha com número de fatura no arquivo.');
  if (!inicio || !fim || inicio > fim) throw new Error('Informe a janela de datas (início e fim) da conferência.');
  const conferidas = await conferirLinhas(db, unicas);

  // Grava sem desfazer o tratamento do auditor (status IGNORADA e observacao ficam).
  const chaves = conferidas.map((c) => c.chave);
  const existentes = new Map();
  for (let i = 0; i < chaves.length; i += 100) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await db.from('conferencia_faturas_email').select('chave,status,observacao').in('chave', chaves.slice(i, i + 100));
    if (error) throw new Error(`Leitura: ${error.message}`);
    (data || []).forEach((d) => existentes.set(d.chave, d));
  }
  const contar = (s) => conferidas.filter((c) => c.status === s).length;
  const { data: rodada, error: eRod } = await db.from('conferencia_faturas_rodadas').insert({
    janela_inicio: inicio, janela_fim: fim, pergunta_numero: pergunta ? Number(pergunta) : null, caixas: caixas.join(', ') || null,
    total: conferidas.length, integradas: contar('INTEGRADA'), nao_integradas: contar('NAO_INTEGRADA'), divergentes: contar('VALOR_DIVERGENTE'),
    executado_por: executadoPor,
  }).select('id').single();
  if (eRod) throw new Error(`Rodada: ${eRod.message} (aplicar a migration 20261202_003_conferencia_faturas_email.sql)`);

  const registros = conferidas.map((c) => {
    const ant = existentes.get(c.chave);
    return {
      ...c,
      rodada_id: rodada.id,
      status: ant?.status === 'IGNORADA' && c.status !== 'INTEGRADA' ? 'IGNORADA' : c.status,
      observacao: c.observacao || ant?.observacao || null,
    };
  });
  for (let i = 0; i < registros.length; i += 200) {
    // eslint-disable-next-line no-await-in-loop
    const { error } = await db.from('conferencia_faturas_email').upsert(registros.slice(i, i + 200), { onConflict: 'chave' });
    if (error) {
      // Rodada pela metade nao pode contar como dia conferido.
      // eslint-disable-next-line no-await-in-loop
      await db.from('conferencia_faturas_rodadas').delete().eq('id', rodada.id);
      throw new Error(`Gravação: ${error.message}`);
    }
  }
  const rec = await reconferirPendentes(db);

  // Relatorio: pendentes atuais (inclui dias anteriores) por auditor.
  const reais = (v) => (v == null ? '-' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
  const dataBr = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '-');
  const { data } = await db.from('conferencia_faturas_email').select('*').in('status', ['NAO_INTEGRADA', 'VALOR_DIVERGENTE']).order('recebido_em');
  const pendentes = data || [];
  const porAuditor = new Map();
  pendentes.forEach((p) => { const k = p.auditor_nome || 'Sem auditor na carteira'; porAuditor.set(k, [...(porAuditor.get(k) || []), p]); });
  const linhaTxt = (p) => `- ${nomeTransportadora(p) || '-'}${cnpjDivergente(p) ? ' (CNPJ diverge)' : ''} · fatura ${p.numero_fatura} · ${reais(p.valor)} · venc. ${dataBr(p.vencimento)} · recebida ${dataBr(p.recebido_em)} (${p.caixa || '-'}${p.tipo ? `, ${p.tipo}` : ''})${p.status === 'VALOR_DIVERGENTE' ? ` · na AMD: ${reais(p.valor_amd)}` : ''}`;
  const n = registros.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
  const texto = [
    `Conferência faturas do e-mail x AMD — janela ${dataBr(inicio)} a ${dataBr(fim)}${caixas.length ? ` (caixas: ${caixas.join(', ')})` : ''}.`,
    `- Faturas encontradas nos e-mails: ${registros.length} · integradas: ${n.INTEGRADA || 0} · NÃO integradas: ${n.NAO_INTEGRADA || 0} · valor diferente: ${n.VALOR_DIVERGENTE || 0}${n.IGNORADA ? ` · já tratadas: ${n.IGNORADA}` : ''}.`,
    rec.integradas ? `- ${rec.integradas} pendência(s) de dias anteriores já entraram na AMD.` : '',
    `- Pendentes no total (incluindo dias anteriores): ${pendentes.length}.`,
    ...[...porAuditor.entries()].flatMap(([aud, lista]) => [`**${aud}** (${lista.length})`, ...lista.map(linhaTxt)]),
    'Painel com o detalhe e para marcar o que já foi tratado: Automação → Robôs → Faturas do e-mail x AMD.',
  ].filter(Boolean).join('\n');
  await db.from('conferencia_faturas_rodadas').update({ resumo: texto.slice(0, 8000) }).eq('id', rodada.id);
  return { registros, pendentes, porAuditor, texto };
}

// A pergunta so esta cumprida se ha rodada gravada dela ou de uma janela que cobre a dela.
export async function conferenciaGravada(db, pergunta) {
  const { data, error } = await db.from('conferencia_faturas_rodadas').select('pergunta_numero,janela_inicio,janela_fim').order('janela_fim', { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  const j = janelaDaPergunta(pergunta.pergunta);
  return (data || []).some((r) => r.pergunta_numero === pergunta.numero || (j && r.janela_inicio <= j.inicio && r.janela_fim >= j.fim));
}
