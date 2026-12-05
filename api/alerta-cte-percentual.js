/**
 * Alerta de frete fracionado por % do valor da NF.
 *
 * POST /api/alerta-cte-percentual
 * Busca alertas ainda não enviados (ou os IDs passados), manda e-mail resumo com:
 *  - Cards por canal
 *  - Top regiões (UF de origem) com maior % médio
 *  - Top transportadoras com maior % médio
 *  - Tabela detalhe dos maiores casos
 * Inclui anexo Excel com todos os casos.
 */
import { createClient } from '@supabase/supabase-js';
import XLSX from 'xlsx-js-style';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const LINHAS_CORPO = 15;

function getClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Variáveis SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY não configuradas.');
  return createClient(url, key, { auth: { persistSession: false } });
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const pct = (v) => (v == null || v === '' ? '—' : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const dataBr = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—');

function serialData(v) {
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000 + 25569 : null;
}

const FMT = { moeda: '"R$" #,##0.00;[Red]-"R$" #,##0.00', pct: '#,##0.00"%"', num: '#,##0.##', data: 'dd/mm/yyyy' };

function montarPlanilha(alertas) {
  const colunas = [
    { t: 'CT-e', tipo: 'texto', get: (a) => a.numero_cte },
    { t: 'Emissão', tipo: 'data', get: (a) => a.data_emissao },
    { t: 'Transportadora', tipo: 'texto', get: (a) => a.transportadora },
    { t: 'Tomador', tipo: 'texto', get: (a) => a.tomador_servico },
    { t: 'Canal', tipo: 'texto', get: (a) => a.canal },
    { t: 'Valor NF', tipo: 'moeda', get: (a) => a.valor_nf },
    { t: 'Frete cobrado', tipo: 'moeda', get: (a) => a.valor_cte },
    { t: '% Frete/NF', tipo: 'pct', get: (a) => a.percentual_frete },
    { t: 'Limiar aplicado (%)', tipo: 'pct', get: (a) => a.limiar_aplicado },
    { t: 'Peso (kg)', tipo: 'num', get: (a) => a.peso },
    { t: 'Origem', tipo: 'texto', get: (a) => [a.cidade_origem, a.uf_origem].filter(Boolean).join('/') },
    { t: 'Destino', tipo: 'texto', get: (a) => [a.cidade_destino, a.uf_destino].filter(Boolean).join('/') },
    { t: 'Status', tipo: 'texto', get: (a) => a.status },
  ];

  const borda = { style: 'thin', color: { rgb: 'D9E1F2' } };
  const bordas = { top: borda, bottom: borda, left: borda, right: borda };
  const ws = {};
  colunas.forEach((c, ci) => {
    ws[XLSX.utils.encode_cell({ r: 0, c: ci })] = {
      t: 's', v: c.t,
      s: { font: { bold: true, color: { rgb: 'FFFFFF' }, name: 'Calibri', sz: 11 }, fill: { fgColor: { rgb: '7C3AED' } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: bordas },
    };
  });
  const largura = colunas.map((c) => c.t.length + 4);
  alertas.forEach((a, ri) => {
    const fundo = ri % 2 ? { fgColor: { rgb: 'F5F3FF' } } : { fgColor: { rgb: 'FFFFFF' } };
    const altaAtencao = Number(a.percentual_frete) >= 20;
    colunas.forEach((c, ci) => {
      let v = c.get(a);
      const estilo = { fill: fundo, border: bordas, font: { name: 'Calibri', sz: 10 }, alignment: { vertical: 'top' } };
      let cel;
      if (v == null || v === '') {
        cel = { t: 's', v: '', s: estilo };
      } else if (c.tipo === 'data') {
        const serial = serialData(v);
        cel = serial == null ? { t: 's', v: String(v), s: estilo } : { t: 'n', v: serial, z: FMT.data, s: { ...estilo, alignment: { horizontal: 'center' } } };
      } else if (['moeda', 'pct', 'num'].includes(c.tipo) && Number.isFinite(Number(v)) && typeof v !== 'boolean') {
        const destaque = c.t === '% Frete/NF' && altaAtencao
          ? { ...estilo, font: { ...estilo.font, bold: true, color: { rgb: 'B91C1C' } } }
          : (c.t === 'Frete cobrado' ? { ...estilo, font: { ...estilo.font, bold: true } } : estilo);
        cel = { t: 'n', v: Number(v), z: FMT[c.tipo], s: destaque };
      } else {
        cel = { t: 's', v: String(v), s: estilo };
      }
      ws[XLSX.utils.encode_cell({ r: ri + 1, c: ci })] = cel;
      largura[ci] = Math.max(largura[ci], Math.min(40, String(cel.v).length + 3));
    });
  });
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: alertas.length, c: colunas.length - 1 } });
  ws['!cols'] = largura.map((wch) => ({ wch }));
  ws['!rows'] = [{ hpt: 30 }];
  ws['!autofilter'] = { ref: ws['!ref'] };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Frete alto por % NF');
  return congelarTitulo(Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))).toString('base64');
}

function congelarTitulo(buffer) {
  try {
    const arquivos = unzipSync(new Uint8Array(buffer));
    const nome = 'xl/worksheets/sheet1.xml';
    const xml = strFromU8(arquivos[nome]).replace(
      /<sheetView workbookViewId="0"\/>/,
      '<sheetView workbookViewId="0"><pane xSplit="3" ySplit="1" topLeftCell="D2" activePane="bottomRight" state="frozen"/></sheetView>',
    );
    arquivos[nome] = strToU8(xml);
    return Buffer.from(zipSync(arquivos));
  } catch {
    return buffer;
  }
}

function agruparPorCanal(alertas) {
  const map = {};
  for (const a of alertas) {
    const c = a.canal || 'A DEFINIR';
    if (!map[c]) map[c] = { qtd: 0, somaFrete: 0, somaNf: 0, somaPct: 0, maxPct: 0, transportadoras: {} };
    const p = Number(a.percentual_frete || 0);
    map[c].qtd++;
    map[c].somaFrete += Number(a.valor_cte || 0);
    map[c].somaNf += Number(a.valor_nf || 0);
    map[c].somaPct += p;
    if (p > map[c].maxPct) map[c].maxPct = p;
    const tr = a.transportadora || '—';
    map[c].transportadoras[tr] = (map[c].transportadoras[tr] || 0) + 1;
  }
  return Object.entries(map)
    .sort((a, b) => b[1].qtd - a[1].qtd)
    .map(([canal, d]) => ({
      canal,
      qtd: d.qtd,
      avgPct: d.qtd ? d.somaPct / d.qtd : 0,
      maxPct: d.maxPct,
      totalFrete: d.somaFrete,
      pctMedioGlobal: d.somaNf > 0 ? (d.somaFrete / d.somaNf) * 100 : 0,
      topTransp: Object.entries(d.transportadoras).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n).join(', '),
    }));
}

function agruparPorUf(alertas) {
  const map = {};
  for (const a of alertas) {
    const uf = a.uf_origem || 'N/D';
    if (!map[uf]) map[uf] = { qtd: 0, somaPct: 0, maxPct: 0, totalFrete: 0 };
    const p = Number(a.percentual_frete || 0);
    map[uf].qtd++;
    map[uf].somaPct += p;
    if (p > map[uf].maxPct) map[uf].maxPct = p;
    map[uf].totalFrete += Number(a.valor_cte || 0);
  }
  return Object.entries(map)
    .sort((a, b) => (b[1].somaPct / b[1].qtd) - (a[1].somaPct / a[1].qtd))
    .slice(0, 10)
    .map(([uf, d]) => ({ uf, qtd: d.qtd, avgPct: d.qtd ? d.somaPct / d.qtd : 0, maxPct: d.maxPct, totalFrete: d.totalFrete }));
}

function agruparPorTransportadora(alertas) {
  const map = {};
  for (const a of alertas) {
    const tr = a.transportadora || '—';
    if (!map[tr]) map[tr] = { qtd: 0, somaPct: 0, maxPct: 0, canais: new Set() };
    const p = Number(a.percentual_frete || 0);
    map[tr].qtd++;
    map[tr].somaPct += p;
    if (p > map[tr].maxPct) map[tr].maxPct = p;
    if (a.canal) map[tr].canais.add(a.canal);
  }
  return Object.entries(map)
    .sort((a, b) => (b[1].somaPct / b[1].qtd) - (a[1].somaPct / a[1].qtd))
    .slice(0, 10)
    .map(([nome, d]) => ({ nome, qtd: d.qtd, avgPct: d.qtd ? d.somaPct / d.qtd : 0, maxPct: d.maxPct, canais: [...d.canais].join(', ') }));
}

const COR_PCT = (p) => {
  if (p >= 25) return '#7F1D1D';
  if (p >= 20) return '#B91C1C';
  if (p >= 15) return '#D97706';
  if (p >= 10) return '#059669';
  return '#475569';
};

function montarHtml(alertas, limiar, link) {
  const totalFrete = alertas.reduce((s, a) => s + Number(a.valor_cte || 0), 0);
  const totalNf = alertas.reduce((s, a) => s + Number(a.valor_nf || 0), 0);
  const avgPct = totalNf > 0 ? (totalFrete / totalNf) * 100 : 0;
  const acima15 = alertas.filter((a) => Number(a.percentual_frete) >= 15).length;
  const acima20 = alertas.filter((a) => Number(a.percentual_frete) >= 20).length;
  const porCanal = agruparPorCanal(alertas);
  const porUf = agruparPorUf(alertas);
  const porTransp = agruparPorTransportadora(alertas);
  const exibidos = [...alertas].sort((a, b) => Number(b.percentual_frete) - Number(a.percentual_frete)).slice(0, LINHAS_CORPO);

  const thS = 'text-align:left;padding:7px 10px;background:#f1f5f9;border-bottom:2px solid #cbd5e1;font-size:12px;white-space:nowrap;color:#1e293b';
  const tdS = 'padding:6px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;vertical-align:top';
  const trZebra = (i) => i % 2 ? 'background:#fafafa' : 'background:#fff';

  const cardsCanal = porCanal.map((c) => `
<div style="flex:1;min-width:160px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px">
  <div style="font-size:11px;font-weight:700;color:#7C3AED;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">${esc(c.canal)}</div>
  <div style="font-size:22px;font-weight:800;color:${COR_PCT(c.avgPct)}">${pct(c.avgPct.toFixed(1))}</div>
  <div style="font-size:11px;color:#64748b;margin-top:2px">média · pico ${pct(c.maxPct.toFixed(1))}</div>
  <div style="font-size:11px;color:#64748b;margin-top:4px"><strong>${c.qtd}</strong> CT-e · ${brl(c.totalFrete)}</div>
  ${c.topTransp ? `<div style="font-size:10px;color:#94a3b8;margin-top:4px;border-top:1px solid #f1f5f9;padding-top:4px">${esc(c.topTransp)}</div>` : ''}
</div>`).join('');

  const linhasUf = porUf.map((u, i) => `<tr style="${trZebra(i)}">
<td style="${tdS}"><strong>${esc(u.uf)}</strong></td>
<td style="${tdS};text-align:center">${u.qtd}</td>
<td style="${tdS};text-align:right;font-weight:700;color:${COR_PCT(u.avgPct)}">${pct(u.avgPct.toFixed(1))}</td>
<td style="${tdS};text-align:right;color:${COR_PCT(u.maxPct)}">${pct(u.maxPct.toFixed(1))}</td>
<td style="${tdS};text-align:right">${brl(u.totalFrete)}</td>
</tr>`).join('');

  const linhasTransp = porTransp.map((t, i) => `<tr style="${trZebra(i)}">
<td style="${tdS}"><strong>${esc(t.nome)}</strong><br><span style="color:#94a3b8;font-size:10px">${esc(t.canais)}</span></td>
<td style="${tdS};text-align:center">${t.qtd}</td>
<td style="${tdS};text-align:right;font-weight:700;color:${COR_PCT(t.avgPct)}">${pct(t.avgPct.toFixed(1))}</td>
<td style="${tdS};text-align:right;color:${COR_PCT(t.maxPct)}">${pct(t.maxPct.toFixed(1))}</td>
</tr>`).join('');

  const linhasCte = exibidos.map((a, i) => {
    const p = Number(a.percentual_frete);
    return `<tr style="${trZebra(i)}">
<td style="${tdS}"><strong>${esc(a.numero_cte || '—')}</strong><br><span style="color:#64748b;font-size:10px">${dataBr(a.data_emissao)}</span></td>
<td style="${tdS}">${esc(a.transportadora || '—')}<br><span style="color:#94a3b8;font-size:10px">${esc(a.canal || '—')}</span></td>
<td style="${tdS}"><span style="color:#64748b">${esc(a.uf_origem || '—')}</span> → <span style="color:#64748b">${esc(a.uf_destino || '—')}</span><br><span style="font-size:10px;color:#94a3b8">${esc(a.cidade_origem || '')} → ${esc(a.cidade_destino || '')}</span></td>
<td style="${tdS};text-align:right">${brl(a.valor_nf)}</td>
<td style="${tdS};text-align:right">${brl(a.valor_cte)}</td>
<td style="${tdS};text-align:right;font-size:14px;font-weight:800;color:${COR_PCT(p)}">${pct(p.toFixed(1))}</td>
</tr>`;
  }).join('');

  return `<div style="font-family:Arial,sans-serif;color:#0f172a;max-width:950px">

<div style="background:linear-gradient(135deg,#7C3AED,#4F46E5);border-radius:12px;padding:20px 24px;color:#fff;margin-bottom:20px">
  <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;opacity:.8;margin-bottom:4px">Controle de Frete Fracionado</div>
  <div style="font-size:22px;font-weight:800;margin-bottom:12px">Frete acima de ${pct(limiar)} do valor da NF</div>
  <div style="display:flex;gap:24px;flex-wrap:wrap">
    <div><div style="font-size:28px;font-weight:900">${alertas.length}</div><div style="font-size:11px;opacity:.8">CT-e(s) alertados</div></div>
    <div><div style="font-size:28px;font-weight:900">${pct(avgPct.toFixed(1))}</div><div style="font-size:11px;opacity:.8">% médio (frete/NF)</div></div>
    <div><div style="font-size:28px;font-weight:900">${acima15}</div><div style="font-size:11px;opacity:.8">acima de 15%</div></div>
    <div><div style="font-size:28px;font-weight:900">${acima20}</div><div style="font-size:11px;opacity:.8">acima de 20%</div></div>
    <div><div style="font-size:28px;font-weight:900">${brl(totalFrete)}</div><div style="font-size:11px;opacity:.8">total frete alertado</div></div>
  </div>
</div>

<div style="font-size:13px;font-weight:700;color:#374151;margin-bottom:10px;text-transform:uppercase;letter-spacing:.5px">Por canal</div>
<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:24px">${cardsCanal}</div>

<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:24px">
  <div>
    <div style="font-size:13px;font-weight:700;color:#374151;margin-bottom:8px;text-transform:uppercase;letter-spacing:.5px">Top origens (UF) por % médio</div>
    <table style="border-collapse:collapse;width:100%">
      <thead><tr>
        <th style="${thS}">UF</th><th style="${thS};text-align:center">CT-e</th>
        <th style="${thS};text-align:right">% médio</th><th style="${thS};text-align:right">Pico</th>
        <th style="${thS};text-align:right">Total frete</th>
      </tr></thead><tbody>${linhasUf}</tbody>
    </table>
  </div>
  <div>
    <div style="font-size:13px;font-weight:700;color:#374151;margin-bottom:8px;text-transform:uppercase;letter-spacing:.5px">Top transportadoras por % médio</div>
    <table style="border-collapse:collapse;width:100%">
      <thead><tr>
        <th style="${thS}">Transportadora</th><th style="${thS};text-align:center">CT-e</th>
        <th style="${thS};text-align:right">% médio</th><th style="${thS};text-align:right">Pico</th>
      </tr></thead><tbody>${linhasTransp}</tbody>
    </table>
  </div>
</div>

<div style="font-size:13px;font-weight:700;color:#374151;margin-bottom:8px;text-transform:uppercase;letter-spacing:.5px">
  Maiores % individuais (${exibidos.length} de ${alertas.length} — base completa no anexo Excel)
</div>
<table style="border-collapse:collapse;width:100%">
  <thead><tr>
    <th style="${thS}">CT-e</th><th style="${thS}">Transportadora / canal</th><th style="${thS}">Rota</th>
    <th style="${thS};text-align:right">Valor NF</th><th style="${thS};text-align:right">Frete</th>
    <th style="${thS};text-align:right">% Frete</th>
  </tr></thead><tbody>${linhasCte}</tbody>
</table>

${link ? `<p style="margin-top:16px;font-size:12px">Acesse a tela <a href="${esc(link)}">Frete fracionado — controle de %</a> para marcar como verificado ou anomalia.</p>` : ''}
<p style="font-size:11px;color:#94a3b8;margin-top:12px;border-top:1px solid #f1f5f9;padding-top:8px">Central de Fretes — alerta automático gerado na importação de CT-e.</p>
</div>`;
}

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, erro: 'Método não permitido.' });
  }
  try {
    const supabase = getClient();
    const { data: cfg } = await supabase.from('cte_alerta_percentual_config').select('*').eq('id', 1).maybeSingle();
    if (!cfg?.ativo || !cfg?.enviar_email) return res.status(200).json({ ok: true, enviados: 0, aviso: 'Envio de e-mail desativado.' });

    const destinatarios = String(cfg.emails || '').split(/[;,\s]+/).map((e) => e.trim()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (!destinatarios.length) return res.status(200).json({ ok: true, enviados: 0, aviso: 'Nenhum e-mail destinatário cadastrado.' });

    const ids = Array.isArray(req.body?.ids)
      ? [...new Set(req.body.ids.map(Number).filter(Number.isInteger))].slice(0, 2000)
      : null;
    let alertas = [];
    if (ids) {
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await supabase.from('cte_alertas_percentual').select('*').in('id', ids.slice(i, i + 200));
        if (error) throw error;
        alertas.push(...(data || []));
      }
      alertas.sort((x, y) => Number(y.percentual_frete) - Number(x.percentual_frete));
    } else {
      const { data, error } = await supabase
        .from('cte_alertas_percentual')
        .select('*')
        .is('email_enviado_em', null)
        .order('percentual_frete', { ascending: false })
        .limit(2000);
      if (error) throw error;
      alertas = data || [];
    }
    if (!alertas.length) return res.status(200).json({ ok: true, enviados: 0 });

    const limiar = Number(cfg.limiar_percentual || 10);
    const appUrl = process.env.APP_URL || (req.headers.host ? `https://${req.headers.host}` : '');
    const hoje = new Date().toISOString().slice(0, 10);
    const avgPct = (() => {
      const nf = alertas.reduce((s, a) => s + Number(a.valor_nf || 0), 0);
      const fr = alertas.reduce((s, a) => s + Number(a.valor_cte || 0), 0);
      return nf > 0 ? (fr / nf) * 100 : 0;
    })();
    const assunto = `Frete fracionado: ${alertas.length} CT-e(s) acima de ${limiar}% da NF (média ${avgPct.toFixed(1)}%)`;
    const html = montarHtml(alertas, limiar, appUrl);
    const planilhaBase64 = montarPlanilha(alertas);

    if (req.body?.dryRun === true) {
      return res.status(200).json({
        ok: true, dryRun: true, alertas: alertas.length, destinatarios: destinatarios.length,
        htmlKb: Math.round(html.length / 1024), xlsxKb: Math.round(planilhaBase64.length / 1024),
      });
    }

    const centralUrl = process.env.CENTRAL_SOLICITACOES_SUPABASE_URL || process.env.VITE_CENTRAL_SOLICITACOES_SUPABASE_URL || 'https://zejguyckbnmyxkuagsyj.supabase.co';
    const centralKey = process.env.CENTRAL_SOLICITACOES_SUPABASE_KEY || process.env.VITE_CENTRAL_SOLICITACOES_SUPABASE_KEY || 'sb_publishable_J0i_Olz3JBp_86-Xcd4MPQ_uH5vnHUS';

    if (process.env.RESEND_API_KEY || process.env.ALERTA_EMAIL_TOKEN) {
      const anexo = { filename: `frete-alto-percentual-${hoje}.xlsx`, content: planilhaBase64 };
      const dados = { to: destinatarios, subject: assunto, html, attachments: [anexo] };
      const resposta = process.env.RESEND_API_KEY
        ? await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: process.env.ALERTA_EMAIL_FROM || 'Central de Fretes <onboarding@resend.dev>', ...dados }),
        })
        : await fetch(`${centralUrl}/functions/v1/alerta-cte-email`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${centralKey}`, apikey: centralKey, 'x-alerta-token': process.env.ALERTA_EMAIL_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify(dados),
        });
      if (!resposta.ok) {
        const detalhe = await resposta.text().catch(() => '');
        return res.status(502).json({ ok: false, erro: `Provedor de e-mail recusou (${resposta.status}). ${detalhe.slice(0, 300)}` });
      }
    } else {
      for (const to of destinatarios) {
        const resposta = await fetch(`${centralUrl}/functions/v1/resend-email`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${centralKey}`, apikey: centralKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to, nome: 'Controle de Frete', protocolo: `FRETE-PCT-${hoje}`,
            status: assunto, mensagem: `${alertas.length} CT-e(s) com frete acima de ${limiar}% do valor da NF. Veja o e-mail completo com cards e análise por região.`, link: appUrl,
          }),
        });
        if (!resposta.ok) {
          const detalhe = await resposta.text().catch(() => '');
          return res.status(502).json({ ok: false, erro: `Envio recusou (${resposta.status}). ${detalhe.slice(0, 300)}` });
        }
      }
    }

    const enviadosIds = alertas.map((a) => a.id);
    for (let i = 0; i < enviadosIds.length; i += 200) {
      await supabase.from('cte_alertas_percentual').update({ email_enviado_em: new Date().toISOString() }).in('id', enviadosIds.slice(i, i + 200));
    }
    return res.status(200).json({ ok: true, enviados: alertas.length, destinatarios: destinatarios.length });
  } catch (error) {
    return res.status(500).json({ ok: false, erro: error?.message || 'Erro ao enviar alerta.' });
  }
}
