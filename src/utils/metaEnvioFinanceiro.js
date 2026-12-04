// Meta de envio de fatura ao financeiro antes do vencimento.
// Mede: das faturas com vencimento no mes, quantas % foram enviadas ao financeiro
// com antecedencia de X dias (padrao 10) antes do vencimento.
// data_envio = a menor entre data_envio_erp (envio RP) e lancamento_financeiro_em (partida SAP).

import { situacaoPagamento } from './diagnosticoFaturas.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const int = (v) => Number(v || 0).toLocaleString('pt-BR');
export const pctTxt = (v) => `${(Math.floor(Number(v || 0) * 10 + 1e-9) / 10).toFixed(1).replace('.', ',')}%`;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesExtenso = (c) => (c ? `${MESES[Number(c.slice(5, 7)) - 1]} de ${c.slice(0, 4)}` : '');
const dataBr = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '-');
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : '');
const somarDias = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
function diaBrasilia(v) {
  if (!v) return '';
  if (String(v).length <= 10) return isoDate(v);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - 3 * 36e5).toISOString().slice(0, 10);
}

export const BASES_META_ENVIO = {
  LANCAMENTO: 'Lançadas no mês (data envio ao financeiro)',
  VENCIMENTO: 'Com vencimento no mês',
  EMISSAO: 'Emitidas no mês',
};
const CAMPO_BASE = { VENCIMENTO: 'data_vencimento', EMISSAO: 'data_emissao' };

// Retorna a data de envio ao financeiro: a menor entre data_envio_erp e lancamento_financeiro_em.
export function dataEnvioFinanceiro(f) {
  const a = isoDate(f.data_envio_erp);
  const b = isoDate(f.lancamento_financeiro_em);
  if (a && b) return a < b ? a : b;
  return a || b || '';
}

export function calcularMetaEnvioFinanceiro(
  faturas = [],
  { mes, meta = 69, antecedencia = 10, limiarPrazo = 28, pctPrazoCurto = 35, base = 'LANCAMENTO', hoje = diaBrasilia(new Date().toISOString()), duplicada = () => false } = {},
) {
  const vazio = () => ({ qtd: 0, valor: 0 });
  const somar = (a, f) => { a.qtd += 1; a.valor += Number(f.valor_fatura || 0); };
  const r = { NO_PRAZO: vazio(), COM_ATRASO: vazio(), NAO_ENVIADO: vazio(), SEM_DATA: vazio() };
  const fora = { canceladas: vazio(), baixadas: vazio(), duplicadas: vazio() };
  const linhas = [];
  const porTransp = new Map();
  const porAuditor = new Map();

  for (const f of faturas) {
    const dataFiltro = base === 'LANCAMENTO' ? dataEnvioFinanceiro(f) : isoDate(f[CAMPO_BASE[base] || 'data_vencimento']);
    if (!dataFiltro.startsWith(mes)) continue;
    const sit = situacaoPagamento(f);
    if (sit === 'CANCELADA') { somar(fora.canceladas, f); continue; }
    if (sit === 'BAIXADA') { somar(fora.baixadas, f); continue; }
    if (duplicada(f)) { somar(fora.duplicadas, f); continue; }

    const venc = isoDate(f.data_vencimento);
    const emissao = isoDate(f.data_emissao);
    const envio = dataEnvioFinanceiro(f);

    const prazoFatura = (emissao && venc)
      ? Math.round((Date.parse(`${venc}T12:00:00Z`) - Date.parse(`${emissao}T12:00:00Z`)) / 864e5)
      : null;
    const antFatura = (prazoFatura != null && prazoFatura < limiarPrazo)
      ? Math.max(1, Math.floor(prazoFatura * pctPrazoCurto / 100))
      : antecedencia;

    const limite = venc ? somarDias(venc, -antFatura) : '';

    let situacao;
    if (!venc) situacao = 'SEM_DATA';
    else if (envio && envio <= limite) situacao = 'NO_PRAZO';
    else if (envio) situacao = 'COM_ATRASO';
    else situacao = 'NAO_ENVIADO';

    const diasAntes = envio && venc
      ? Math.round((Date.parse(`${venc}T12:00:00Z`) - Date.parse(`${envio}T12:00:00Z`)) / 864e5)
      : null;

    somar(r[situacao], f);
    const l = {
      id: f.id, numero: String(f.numero_fatura || ''),
      transportadora: (f.transportadora || '').trim() || '(sem nome)',
      auditor: (f.auditor_nome || '').trim() || 'Sem auditor',
      emissao, venc, prazoFatura, antFatura, limite, envio, diasAntes, situacao,
      valor: Number(f.valor_fatura || 0),
    };
    linhas.push(l);

    for (const [mapa, nome] of [[porTransp, l.transportadora], [porAuditor, l.auditor]]) {
      const g = mapa.get(nome) || { nome, noPrazo: 0, comAtraso: 0, naoEnviado: 0, total: 0 };
      g.total += 1;
      if (situacao === 'NO_PRAZO') g.noPrazo += 1;
      else if (situacao === 'COM_ATRASO') g.comAtraso += 1;
      else if (situacao === 'NAO_ENVIADO') g.naoEnviado += 1;
      mapa.set(nome, g);
    }
  }

  const total = { qtd: r.NO_PRAZO.qtd + r.COM_ATRASO.qtd + r.NAO_ENVIADO.qtd, valor: r.NO_PRAZO.valor + r.COM_ATRASO.valor + r.NAO_ENVIADO.valor };
  const pctMeta = total.qtd ? (r.NO_PRAZO.qtd / total.qtd) * 100 : 0;
  const ordenar = (m) => [...m.values()].sort((a, b) => b.total - a.total);

  return {
    mes, meta, antecedencia, limiarPrazo, pctPrazoCurto, base, hoje,
    situacoes: r, fora, total, pctMeta,
    atingiu: total.qtd > 0 && pctMeta >= meta,
    parcial: hoje.slice(0, 7) <= mes,
    porTransportadora: ordenar(porTransp),
    porAuditor: ordenar(porAuditor),
    linhas,
  };
}

export function gerarLaudoEnvioFinanceiroHtml(m, { geradoEm = new Date().toLocaleString('pt-BR') } = {}) {
  const cor = m.atingiu ? '#15803d' : '#b91c1c';
  const baseTxt = { LANCAMENTO: 'lançadas ao financeiro', VENCIMENTO: 'com vencimento', EMISSAO: 'emitidas' }[m.base] || 'lançadas ao financeiro';
  const tabela = (cols, linhas, total) =>
    `<table><thead><tr>${cols.map((c) => `<th class="${c.d ? 'd' : ''}">${esc(c.t)}</th>`).join('')}</tr></thead><tbody>${linhas.map((l) => `<tr>${l.map((v, i) => `<td class="${cols[i].d ? 'd' : ''}">${v}</td>`).join('')}</tr>`).join('')}${total ? `<tr class="tot">${total.map((v, i) => `<td class="${cols[i].d ? 'd' : ''}">${v}</td>`).join('')}</tr>` : ''}</tbody></table>`;

  const grupo = (nome, lista, max) => {
    const cols = [{ t: nome }, { t: 'Total', d: 1 }, { t: 'No prazo', d: 1 }, { t: 'Com atraso', d: 1 }, { t: 'Não enviado', d: 1 }, { t: '% no prazo', d: 1 }];
    const lin = (g) => [esc(g.nome), int(g.total), int(g.noPrazo), int(g.comAtraso), int(g.naoEnviado), g.total ? pctTxt((g.noPrazo / g.total) * 100) : '-'];
    const totals = lista.reduce((a, g) => { a.total += g.total; a.noPrazo += g.noPrazo; a.comAtraso += g.comAtraso; a.naoEnviado += g.naoEnviado; return a; }, { total: 0, noPrazo: 0, comAtraso: 0, naoEnviado: 0 });
    return tabela(cols,
      lista.slice(0, max).map(lin),
      [lista.length > max ? `Total (${int(lista.length)})` : 'Total', int(totals.total), int(totals.noPrazo), int(totals.comAtraso), int(totals.naoEnviado), totals.total ? pctTxt((totals.noPrazo / totals.total) * 100) : '-'],
    );
  };

  const s = m.situacoes;
  const colsDet = [{ t: 'Fatura' }, { t: 'Transportadora' }, { t: 'Auditor' }, { t: 'Prazo (d)', d: 1 }, { t: 'Ant. req. (d)', d: 1 }, { t: 'Vencimento' }, { t: 'Limite' }, { t: 'Data envio' }, { t: 'Dias antes', d: 1 }, { t: 'Valor', d: 1 }];
  const linDet = (l) => [esc(l.numero), esc(l.transportadora), esc(l.auditor), l.prazoFatura != null ? int(l.prazoFatura) : '-', int(l.antFatura), dataBr(l.venc), dataBr(l.limite), l.envio ? dataBr(l.envio) : '(não enviado)', l.diasAntes != null ? int(l.diasAntes) : '-', brl(l.valor)];
  const noPrazoList = m.linhas.filter((l) => l.situacao === 'NO_PRAZO').sort((a, b) => (a.diasAntes ?? 0) - (b.diasAntes ?? 0));
  const atrasados = m.linhas.filter((l) => l.situacao === 'COM_ATRASO').sort((a, b) => (a.diasAntes ?? 0) - (b.diasAntes ?? 0));
  const naoEnviados = m.linhas.filter((l) => l.situacao === 'NAO_ENVIADO').sort((a, b) => a.venc.localeCompare(b.venc));
  const itemFora = (rot, o) => `${int(o.qtd)} ${rot} (${brl(o.valor)})`;

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Laudo — Envio ao financeiro antes do vencimento — ${esc(mesExtenso(m.mes))}</title>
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
  .criterios{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 16px;font-size:12px;color:#475569;line-height:1.6}
  .nota{font-size:12px;color:#64748b}
  .rodape{font-size:11px;color:#94a3b8;margin-top:24px}
  @media print{body{background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}.pagina{box-shadow:none;margin:0;max-width:none}h2{break-after:avoid}tr{break-inside:avoid}}
</style></head>
<body><div class="pagina">
  <div class="topo">
    <h1>Laudo — Envio de fatura ao financeiro antes do vencimento</h1>
    <p>Faturas ${baseTxt} em ${esc(mesExtenso(m.mes))} · antecedência mínima: ${m.antecedencia} dias · posição em ${dataBr(m.hoje)} · gerado em ${esc(geradoEm)}</p>
  </div>
  <div class="conteudo">
    ${m.parcial ? '<div class="aviso"><b>Resultado parcial:</b> o mês ainda não fechou.</div>' : ''}
    <div class="resultado">
      <div class="rot">Faturas enviadas ao financeiro com ${m.antecedencia} ou mais dias de antecedência em relação ao vencimento</div>
      <div class="val">${m.total.qtd ? pctTxt(m.pctMeta) : '-'}<span class="selo">${!m.total.qtd ? 'SEM FATURAS' : m.atingiu ? 'META ATINGIDA' : 'META NÃO ATINGIDA'}</span></div>
      <div class="barra"><div class="ench"></div><div class="meta"></div></div>
      <div class="leg">Meta: ${pctTxt(m.meta)} · ${int(s.NO_PRAZO.qtd)} de ${int(m.total.qtd)} faturas enviadas com ${m.antecedencia}+ dias de antecedência (${brl(s.NO_PRAZO.valor)} de ${brl(m.total.valor)})</div>
    </div>
    <div class="cards">
      <div class="card"><div class="rot">Enviadas no prazo (≥${m.antecedencia} dias antes)</div><div class="val" style="color:#15803d">${int(s.NO_PRAZO.qtd)}</div><div class="sub">${brl(s.NO_PRAZO.valor)}</div></div>
      <div class="card"><div class="rot">Enviadas com atraso (&lt;${m.antecedencia} dias antes ou após)</div><div class="val" style="color:#b45309">${int(s.COM_ATRASO.qtd)}</div><div class="sub">${brl(s.COM_ATRASO.valor)}</div></div>
      <div class="card"><div class="rot">Não enviadas</div><div class="val" style="color:#b91c1c">${int(s.NAO_ENVIADO.qtd)}</div><div class="sub">${brl(s.NAO_ENVIADO.valor)}</div></div>
      <div class="card"><div class="rot">Total do universo</div><div class="val" style="color:#1e3a8a">${int(m.total.qtd)}</div><div class="sub">${brl(m.total.valor)}</div></div>
    </div>
    ${s.SEM_DATA.qtd ? `<p class="nota">Também no mês: ${int(s.SEM_DATA.qtd)} fatura(s) sem data de vencimento (fora do %).</p>` : ''}

    <h2>Por transportadora</h2>
    ${grupo('Transportadora', m.porTransportadora, 100)}

    <h2>Por auditor</h2>
    ${grupo('Auditor', m.porAuditor, 100)}

    <h2>Enviadas no prazo — ${int(noPrazoList.length)} fatura(s)</h2>
    ${noPrazoList.length ? tabela(colsDet, noPrazoList.map(linDet)) : '<p class="nota">Nenhuma.</p>'}

    <h2>Enviadas com atraso — ${int(atrasados.length)} fatura(s)</h2>
    ${atrasados.length ? tabela(colsDet, atrasados.map(linDet)) : '<p class="nota">Nenhuma.</p>'}

    <h2>Não enviadas — ${int(naoEnviados.length)} fatura(s)</h2>
    ${naoEnviados.length ? tabela(colsDet, naoEnviados.map(linDet)) : '<p class="nota">Nenhuma.</p>'}

    <h2>Critérios</h2>
    <div class="criterios">
      • Universo: faturas ${baseTxt} no mês, excluindo canceladas/substituídas (${itemFora('canceladas', m.fora.canceladas)}), baixadas por saneamento (${itemFora('baixadas', m.fora.baixadas)}) e duplicadas (${itemFora('duplicadas', m.fora.duplicadas)}).<br>
      • Data de envio = a menor entre a data de envio ao ERP (RP) e a data de lançamento de partida SAP, quando houver.<br>
      • Antecedência requerida: prazo ≥ ${m.limiarPrazo} dias → ${m.antecedencia} dias fixos; prazo &lt; ${m.limiarPrazo} dias → ${m.pctPrazoCurto}% do prazo (mínimo 1 dia).<br>
      • No prazo = data de envio ≤ vencimento − antecedência requerida.<br>
      • Percentual sobre o total do universo (${int(m.total.qtd)} faturas), incluindo as não enviadas.
    </div>
    <div class="rodape">Central de Fretes · Auditoria de Fretes · gerado em ${esc(geradoEm)}</div>
  </div>
</div></body></html>`;
}

export function planilhaEnvioFinanceiro(m) {
  return {
    nomeArquivo: `meta-envio-financeiro-${m.mes}.xlsx`,
    aba: 'Faturas',
    colunas: [
      { titulo: 'Fatura', largura: 16 }, { titulo: 'Transportadora', largura: 36 }, { titulo: 'Auditor', largura: 26 },
      { titulo: 'Emissão', largura: 12, tipo: 'data' }, { titulo: 'Vencimento', largura: 12, tipo: 'data' },
      { titulo: 'Prazo (d)', largura: 10, tipo: 'inteiro' }, { titulo: 'Ant. req. (d)', largura: 12, tipo: 'inteiro' },
      { titulo: 'Limite', largura: 14, tipo: 'data' }, { titulo: 'Data envio', largura: 14, tipo: 'data' },
      { titulo: 'Dias antes', largura: 10, tipo: 'inteiro' }, { titulo: 'Situação', largura: 26 }, { titulo: 'Valor', largura: 16, tipo: 'moeda' },
    ],
    linhas: m.linhas.map((l) => [
      l.numero, l.transportadora, l.auditor, l.emissao, l.venc, l.prazoFatura ?? '', l.antFatura,
      l.limite, l.envio || '', l.diasAntes ?? '',
      { NO_PRAZO: 'No prazo', COM_ATRASO: 'Enviado com atraso', NAO_ENVIADO: 'Não enviado', SEM_DATA: 'Sem data vencimento' }[l.situacao] || l.situacao,
      l.valor,
    ]),
    resumo: [
      ['Mês', mesExtenso(m.mes)], ['Base', BASES_META_ENVIO[m.base] || m.base],
      ['Antecedência prazo longo (dias)', m.antecedencia],
      [`Limiar de prazo longo (dias)`, m.limiarPrazo],
      [`% antecedência prazo curto`, `${m.pctPrazoCurto}%`],
      ['Meta', pctTxt(m.meta)], ['Resultado', pctTxt(m.pctMeta)],
      ['Total', m.total.qtd], ['No prazo', m.situacoes.NO_PRAZO.qtd],
      ['Enviado com atraso', m.situacoes.COM_ATRASO.qtd], ['Não enviado', m.situacoes.NAO_ENVIADO.qtd],
    ],
  };
}
