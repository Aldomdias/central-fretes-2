// Meta de pagamento no prazo (ex.: 90%): das faturas pagas, quantas foram compensadas no SAP ate o vencimento.
// Vencimento em fim de semana ou feriado bancario nacional vale ate o proximo dia util. Tudo aqui e puro.
import { situacaoPagamento } from './diagnosticoFaturas.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const int = (v) => Number(v || 0).toLocaleString('pt-BR');
// Trunca: 89,96% nao pode aparecer como 90,0% com selo de meta nao atingida.
export const pctTxt = (v) => `${(Math.floor(Number(v || 0) * 10 + 1e-9) / 10).toFixed(1).replace('.', ',')}%`;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesExtenso = (c) => (c ? `${MESES[Number(c.slice(5, 7)) - 1]} de ${c.slice(0, 4)}` : '');
const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '-');
const iso = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : '');
const somarDias = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 864e5);
// Dia em horario de Brasilia de um timestamp (ou da propria data pura).
function diaBrasilia(v) {
  if (!v) return '';
  if (String(v).length <= 10) return iso(v);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - 3 * 36e5).toISOString().slice(0, 10);
}

export const BASES_META_PAGAMENTO = { VENCIMENTO: 'Com vencimento no mês', PAGAMENTO: 'Pagas no mês', EMISSAO: 'Emitidas no mês' };
const CAMPO_BASE = { VENCIMENTO: 'data_vencimento', PAGAMENTO: 'data_pagamento', EMISSAO: 'data_emissao' };
export const ROTULO_SITUACAO_PRAZO = {
  NO_PRAZO: 'Paga no prazo', ATRASADA: 'Paga em atraso', ABERTA_VENCIDA: 'Em aberto vencida', A_VENCER: 'Em aberto a vencer', SEM_DATA: 'Sem data para apurar',
};

function pascoa(ano) {
  const a = ano % 19; const b = Math.floor(ano / 100); const c = ano % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const x = h + l - 7 * m + 114;
  return `${ano}-${String(Math.floor(x / 31)).padStart(2, '0')}-${String((x % 31) + 1).padStart(2, '0')}`;
}
const cacheFeriados = new Map();
function feriados(ano) {
  if (!cacheFeriados.has(ano)) {
    const p = pascoa(ano);
    cacheFeriados.set(ano, new Set([
      ...['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map((d) => `${ano}-${d}`),
      ...[-48, -47, -2, 60].map((n) => somarDias(p, n)), // carnaval, sexta santa e Corpus Christi
    ]));
  }
  return cacheFeriados.get(ano);
}
export function ehDiaUtil(dia) {
  const semana = new Date(`${dia}T12:00:00Z`).getUTCDay();
  return semana !== 0 && semana !== 6 && !feriados(Number(dia.slice(0, 4))).has(dia);
}
export function vencimentoUtil(dia) {
  let d = dia;
  while (d && !ehDiaUtil(d)) d = somarDias(d, 1);
  return d;
}

/**
 * faturas: todas as da plataforma. mes: AAAA-MM. base: chave de BASES_META_PAGAMENTO.
 * duplicada(f): copia da mesma fatura (fora da conta). nomeAuditor/nomeTransportadora: rotulos unificados.
 */
export function calcularMetaPagamento(faturas = [], { mes, base = 'VENCIMENTO', meta = 90, hoje = diaBrasilia(new Date().toISOString()), duplicada = () => false, nomeAuditor = (f) => f.auditor_nome, nomeTransportadora = (f) => f.transportadora } = {}) {
  const vazio = () => ({ qtd: 0, valor: 0 });
  const somar = (a, f) => { a.qtd += 1; a.valor += Number(f.valor_fatura || 0); };
  const r = { NO_PRAZO: vazio(), ATRASADA: vazio(), ABERTA_VENCIDA: vazio(), A_VENCER: vazio(), SEM_DATA: vazio() };
  const fora = { canceladas: vazio(), baixadas: vazio(), duplicadas: vazio() };
  const atrasoEntrouDepois = vazio();
  let noPrazoCorrido = 0; let baixaManual = 0;
  const linhas = [];
  const porTransp = new Map(); const porAuditor = new Map();
  for (const f of faturas) {
    if (!iso(f[CAMPO_BASE[base]]).startsWith(mes)) continue;
    const sit = situacaoPagamento(f);
    if (sit === 'CANCELADA') { somar(fora.canceladas, f); continue; }
    if (sit === 'BAIXADA') { somar(fora.baixadas, f); continue; }
    if (duplicada(f)) { somar(fora.duplicadas, f); continue; }
    const venc = iso(f.data_vencimento);
    const limite = venc ? vencimentoUtil(venc) : '';
    const paga = sit.startsWith('PAGA');
    const pag = paga ? iso(f.data_pagamento) : '';
    let situacao;
    if (!venc || (paga && !pag)) situacao = 'SEM_DATA';
    else if (paga) situacao = pag <= limite ? 'NO_PRAZO' : 'ATRASADA';
    else situacao = limite < hoje ? 'ABERTA_VENCIDA' : 'A_VENCER';
    const dias = situacao === 'ATRASADA' ? diasEntre(limite, pag) : situacao === 'ABERTA_VENCIDA' ? diasEntre(limite, hoje) : 0;
    const entrada = diaBrasilia(f.importado_em || f.created_at);
    const entrouDepois = Boolean(entrada && limite && entrada > limite);
    const manual = /BAIXA MANUAL/i.test(String(f.partida || ''));
    somar(r[situacao], f);
    if (situacao === 'NO_PRAZO' && pag <= venc) noPrazoCorrido += 1;
    if (situacao === 'ATRASADA' && entrouDepois) somar(atrasoEntrouDepois, f);
    if (manual && pag) baixaManual += 1;
    const l = {
      id: f.id, numero: String(f.numero_fatura || ''), transportadora: String(nomeTransportadora(f) || '').trim() || '(sem nome)', cnpj: f.cnpj_transportadora || '', auditor: String(nomeAuditor(f) || '').trim() || 'Sem auditor',
      emissao: iso(f.data_emissao), venc, limite, pag, dias, situacao, valor: Number(f.valor_fatura || 0), valorPago: f.valor_pago == null ? null : Number(f.valor_pago), partida: f.partida || '', entrada, entrouDepois, status: f.status,
    };
    linhas.push(l);
    for (const [mapa, nome] of [[porTransp, l.transportadora], [porAuditor, l.auditor]]) {
      const g = mapa.get(nome) || { nome, pagas: 0, noPrazo: 0, atrasadas: 0, valorAtrasado: 0, abertas: 0 };
      if (situacao === 'NO_PRAZO') { g.pagas += 1; g.noPrazo += 1; }
      if (situacao === 'ATRASADA') { g.pagas += 1; g.atrasadas += 1; g.valorAtrasado += l.valor; }
      if (situacao === 'ABERTA_VENCIDA') g.abertas += 1;
      mapa.set(nome, g);
    }
  }
  const pct = (a, b) => (b ? (a / b) * 100 : 0);
  const pagas = { qtd: r.NO_PRAZO.qtd + r.ATRASADA.qtd, valor: r.NO_PRAZO.valor + r.ATRASADA.valor };
  const pctMeta = pct(r.NO_PRAZO.qtd, pagas.qtd);
  const faixas = [['1 a 3 dias', 1, 3], ['4 a 7 dias', 4, 7], ['8 a 15 dias', 8, 15], ['16 a 30 dias', 16, 30], ['Mais de 30 dias', 31, Infinity]].map(([rotulo, de, ate]) => {
    const daFaixa = linhas.filter((l) => l.situacao === 'ATRASADA' && l.dias >= de && l.dias <= ate);
    return { rotulo, qtd: daFaixa.length, valor: daFaixa.reduce((s, l) => s + l.valor, 0) };
  });
  const ordenar = (m) => [...m.values()].filter((g) => g.pagas || g.abertas).sort((a, b) => b.atrasadas - a.atrasadas || b.abertas - a.abertas || b.pagas - a.pagas);
  return {
    mes, base, meta, hoje, situacoes: r, fora, pagas, pctMeta, atingiu: pagas.qtd > 0 && pctMeta >= meta,
    pctValor: pct(r.NO_PRAZO.valor, pagas.valor),
    pctCorrido: pct(noPrazoCorrido, pagas.qtd),
    pctComAbertas: pct(r.NO_PRAZO.qtd, pagas.qtd + r.ABERTA_VENCIDA.qtd),
    atrasoEntrouDepois, baixaManual, faixas,
    parcial: hoje.slice(0, 7) <= mes,
    porTransportadora: ordenar(porTransp), porAuditor: ordenar(porAuditor), linhas,
  };
}

export function gerarLaudoMetaPagamentoHtml(m, { geradoEm = new Date().toLocaleString('pt-BR') } = {}) {
  const cor = m.atingiu ? '#15803d' : '#b91c1c';
  const tabela = (cols, linhas, total) => `<table><thead><tr>${cols.map((c) => `<th class="${c.d ? 'd' : ''}">${esc(c.t)}</th>`).join('')}</tr></thead><tbody>${linhas.map((l) => `<tr>${l.map((v, i) => `<td class="${cols[i].d ? 'd' : ''}">${v}</td>`).join('')}</tr>`).join('')}${total ? `<tr class="tot">${total.map((v, i) => `<td class="${cols[i].d ? 'd' : ''}">${v}</td>`).join('')}</tr>` : ''}</tbody></table>`;
  const s = m.situacoes;
  const baseTxt = { VENCIMENTO: 'com vencimento', PAGAMENTO: 'pagas', EMISSAO: 'emitidas' }[m.base];
  const grupo = (nome, lista, max) => {
    const tot = lista.reduce((a, g) => ({ pagas: a.pagas + g.pagas, noPrazo: a.noPrazo + g.noPrazo, atrasadas: a.atrasadas + g.atrasadas, valorAtrasado: a.valorAtrasado + g.valorAtrasado, abertas: a.abertas + g.abertas }), { pagas: 0, noPrazo: 0, atrasadas: 0, valorAtrasado: 0, abertas: 0 });
    const lin = (g, rot) => [rot, int(g.pagas), int(g.noPrazo), int(g.atrasadas), brl(g.valorAtrasado), g.pagas ? pctTxt((g.noPrazo / g.pagas) * 100) : '-', int(g.abertas)];
    return tabela([{ t: nome }, { t: 'Pagas', d: 1 }, { t: 'No prazo', d: 1 }, { t: 'Em atraso', d: 1 }, { t: 'Valor em atraso', d: 1 }, { t: '% no prazo', d: 1 }, { t: 'Abertas vencidas', d: 1 }],
      lista.slice(0, max).map((g) => lin(g, esc(g.nome))),
      lin(tot, lista.length > max ? `Total de todas (${int(lista.length)})` : 'Total'));
  };
  const detalhe = (sit) => m.linhas.filter((l) => l.situacao === sit).sort((a, b) => b.dias - a.dias || b.valor - a.valor);
  const colsDet = [{ t: 'Fatura' }, { t: 'Transportadora' }, { t: 'Auditor' }, { t: 'Vencimento' }, { t: 'Limite (dia útil)' }, { t: 'Pagamento' }, { t: 'Dias', d: 1 }, { t: 'Valor', d: 1 }, { t: 'Partida SAP' }];
  const linDet = (l) => [esc(l.numero) + (l.entrouDepois ? ' *' : ''), esc(l.transportadora), esc(l.auditor), dataBr(l.venc), dataBr(l.limite), dataBr(l.pag), int(l.dias), brl(l.valor), esc(l.partida || '-')];
  const atr = detalhe('ATRASADA'); const abertas = detalhe('ABERTA_VENCIDA');
  const itemFora = (rot, o) => `${int(o.qtd)} ${rot} (${brl(o.valor)})`;
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Laudo da meta de pagamento no prazo — ${esc(mesExtenso(m.mes))}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body{margin:0;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#0f172a}
  .pagina{max-width:1100px;margin:24px auto;background:#fff;border-radius:14px;box-shadow:0 4px 18px rgba(15,23,42,.08);overflow:hidden}
  .topo{background:linear-gradient(135deg,#0f766e,#1e3a8a);color:#fff;padding:26px 32px}
  .topo h1{margin:0;font-size:24px}.topo p{margin:6px 0 0;opacity:.85;font-size:13px}
  .conteudo{padding:24px 32px 32px}
  h2{font-size:17px;color:#1e3a8a;border-bottom:2px solid #dbeafe;padding-bottom:6px;margin:28px 0 8px}
  .resultado{border:2px solid ${cor};border-radius:14px;padding:18px 22px;background:${m.atingiu ? '#f0fdf4' : '#fef2f2'}}
  .resultado .rot{font-size:13px;color:#475569}.resultado .val{font-size:44px;font-weight:800;color:${cor};line-height:1.1}
  .selo{display:inline-block;padding:4px 12px;border-radius:999px;background:${cor};color:#fff;font-weight:700;font-size:13px;margin-left:10px;vertical-align:middle}
  .barra{position:relative;height:18px;background:#e2e8f0;border-radius:999px;margin:14px 0 6px;overflow:hidden}
  .barra .ench{height:100%;width:${Math.min(100, m.pctMeta)}%;background:${cor}}
  .barra .meta{position:absolute;top:0;bottom:0;left:${Math.min(100, m.meta)}%;width:3px;background:#0f172a}
  .leg{font-size:12px;color:#475569}
  .aviso{margin:0 0 14px;padding:10px 14px;border-radius:10px;background:#fef3c7;border:1px solid #fcd34d;font-size:13px}
  .cards{display:flex;gap:12px;flex-wrap:wrap;margin:14px 0 4px}
  .card{flex:1;min-width:190px;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;background:#f8fafc}
  .card .rot{font-size:12px;color:#64748b}.card .val{font-size:22px;font-weight:800;margin-top:4px}.card .sub{font-size:12px;color:#475569;margin-top:2px}
  table{border-collapse:collapse;width:100%;border:1px solid #e2e8f0;margin:6px 0}
  th{background:#1e3a8a;color:#fff;padding:8px 10px;font-size:12px;text-align:left}
  td{padding:6px 10px;font-size:12px;border-bottom:1px solid #e2e8f0}
  tr:nth-child(odd) td{background:#f8fafc}
  .d{text-align:right;white-space:nowrap}.tot td{background:#dbeafe!important;font-weight:700}
  .nota{font-size:12px;color:#64748b}
  .criterios{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 16px;font-size:12px;color:#475569;line-height:1.6}
  .rodape{font-size:11px;color:#94a3b8;margin-top:24px}
  @media print{body{background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}.pagina{box-shadow:none;margin:0;max-width:none}h2{break-after:avoid}tr{break-inside:avoid}}
</style></head>
<body><div class="pagina">
  <div class="topo"><h1>Laudo da meta de pagamento de faturas no prazo</h1>
    <p>Faturas ${baseTxt} em ${esc(mesExtenso(m.mes))} · posição em ${dataBr(m.hoje)} · gerado em ${esc(geradoEm)}</p></div>
  <div class="conteudo">
    ${m.parcial ? '<div class="aviso"><b>Resultado parcial:</b> o mês ainda não fechou.</div>' : ''}
    <div class="resultado">
      <div class="rot">Faturas pagas até o vencimento sobre as faturas pagas</div>
      <div class="val">${m.pagas.qtd ? pctTxt(m.pctMeta) : '-'}<span class="selo">${!m.pagas.qtd ? 'SEM FATURAS PAGAS' : m.atingiu ? 'META ATINGIDA' : 'META NÃO ATINGIDA'}</span></div>
      <div class="barra"><div class="ench"></div><div class="meta"></div></div>
      <div class="leg">Meta: ${pctTxt(m.meta)} · ${int(s.NO_PRAZO.qtd)} de ${int(m.pagas.qtd)} faturas pagas dentro do vencimento (${brl(s.NO_PRAZO.valor)} de ${brl(m.pagas.valor)}; ${pctTxt(m.pctValor)} em valor)</div>
    </div>
    <div class="cards">
      <div class="card"><div class="rot">Pagas no prazo</div><div class="val" style="color:#15803d">${int(s.NO_PRAZO.qtd)}</div><div class="sub">${brl(s.NO_PRAZO.valor)}</div></div>
      <div class="card"><div class="rot">Pagas em atraso</div><div class="val" style="color:#b91c1c">${int(s.ATRASADA.qtd)}</div><div class="sub">${brl(s.ATRASADA.valor)}</div></div>
      <div class="card"><div class="rot">Em aberto vencidas</div><div class="val" style="color:#c2410c">${int(s.ABERTA_VENCIDA.qtd)}</div><div class="sub">${brl(s.ABERTA_VENCIDA.valor)} · ainda não pagas, fora do %</div></div>
      <div class="card"><div class="rot">% contando as abertas vencidas</div><div class="val" style="color:#64748b">${pctTxt(m.pctComAbertas)}</div><div class="sub">cada aberta vencida conta como atraso</div></div>
    </div>
    ${s.A_VENCER.qtd || s.SEM_DATA.qtd ? `<p class="nota">Também no mês: ${int(s.A_VENCER.qtd)} em aberto a vencer e ${int(s.SEM_DATA.qtd)} sem data para apurar (fora do %).</p>` : ''}

    <h2>Tempo de atraso das faturas pagas</h2>
    ${tabela([{ t: 'Atraso (dias corridos após o limite)' }, { t: 'Faturas', d: 1 }, { t: 'Valor', d: 1 }], m.faixas.map((f) => [f.rotulo, int(f.qtd), brl(f.valor)]), ['Total em atraso', int(s.ATRASADA.qtd), brl(s.ATRASADA.valor)])}
    <p class="nota">Das ${int(s.ATRASADA.qtd)} pagas em atraso, ${int(m.atrasoEntrouDepois.qtd)} (${brl(m.atrasoEntrouDepois.valor)}) só foram registradas na plataforma depois do vencimento (marcadas com *). Informativo: contam normalmente como atraso.</p>

    <h2>Por auditor</h2>
    ${grupo('Auditor', m.porAuditor, 100)}
    <h2>Por transportadora (25 com mais atrasos)</h2>
    ${grupo('Transportadora', m.porTransportadora, 25)}

    <h2>Critérios</h2>
    <div class="criterios">
      • Universo: faturas ${baseTxt} no mês, da base da plataforma.<br>
      • Pagamento = data de compensação da fatura no SAP (a última, se houve mais de uma).${m.baixaManual ? ` ${int(m.baixaManual)} fatura(s) com baixa manual: data da baixa registrada.` : ''}<br>
      • No prazo = pagamento até o vencimento; vencimento em fim de semana ou feriado bancário nacional vale até o próximo dia útil. Sem essa regra o resultado seria ${pctTxt(m.pctCorrido)}.<br>
      • Percentual por quantidade de faturas, sobre as pagas com vencimento e data de pagamento. Estornadas sem relançamento contam como em aberto.<br>
      • Fora da apuração: ${itemFora('canceladas/substituídas', m.fora.canceladas)}, ${itemFora('baixadas por saneamento', m.fora.baixadas)} e ${itemFora('duplicadas', m.fora.duplicadas)}.
    </div>

    <h2>Faturas pagas em atraso (${int(atr.length)})</h2>
    ${atr.length ? tabela(colsDet, atr.map(linDet)) : '<p class="nota">Nenhuma.</p>'}
    <h2>Faturas em aberto vencidas (${int(abertas.length)})</h2>
    ${abertas.length ? tabela(colsDet, abertas.map(linDet)) : '<p class="nota">Nenhuma.</p>'}
    <div class="rodape">Central de Fretes · Auditoria de Fretes. A relação completa, incluindo as pagas no prazo, está no Excel.</div>
  </div>
</div></body></html>`;
}

export function planilhaMetaPagamento(m) {
  return {
    nomeArquivo: `meta-pagamento-no-prazo-${m.mes}.xlsx`, aba: 'Faturas',
    colunas: [
      { titulo: 'Fatura', largura: 16 }, { titulo: 'Transportadora', largura: 36 }, { titulo: 'CNPJ', largura: 20 }, { titulo: 'Auditor', largura: 26 },
      { titulo: 'Emissão', largura: 12, tipo: 'data' }, { titulo: 'Vencimento', largura: 12, tipo: 'data' }, { titulo: 'Limite (dia útil)', largura: 14, tipo: 'data' }, { titulo: 'Pagamento (SAP)', largura: 14, tipo: 'data' },
      { titulo: 'Situação', largura: 22 }, { titulo: 'Dias de atraso', largura: 10, tipo: 'inteiro' }, { titulo: 'Valor', largura: 16, tipo: 'moeda' }, { titulo: 'Valor pago', largura: 16, tipo: 'moeda' },
      { titulo: 'Partida SAP', largura: 18 }, { titulo: 'Entrou na plataforma', largura: 14, tipo: 'data' }, { titulo: 'Entrou após o vencimento', largura: 14, tipo: 'centro' },
    ],
    linhas: m.linhas.map((l) => [l.numero, l.transportadora, l.cnpj, l.auditor, l.emissao, l.venc, l.limite, l.pag, ROTULO_SITUACAO_PRAZO[l.situacao], l.dias, l.valor, l.valorPago ?? '', l.partida, l.entrada, l.entrouDepois ? 'Sim' : 'Não']),
    resumo: [
      ['Mês', mesExtenso(m.mes)], ['Base', BASES_META_PAGAMENTO[m.base]], ['Meta', pctTxt(m.meta)], ['Resultado', pctTxt(m.pctMeta)],
      ['Pagas', m.pagas.qtd], ['Pagas no prazo', m.situacoes.NO_PRAZO.qtd], ['Pagas em atraso', m.situacoes.ATRASADA.qtd], ['Em aberto vencidas', m.situacoes.ABERTA_VENCIDA.qtd], ['% contando abertas vencidas', pctTxt(m.pctComAbertas)],
    ],
  };
}
