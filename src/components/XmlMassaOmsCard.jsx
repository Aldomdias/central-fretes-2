import { useState } from 'react';
import { lerCteXml } from '../utils/cteXml';
import { getSupabaseClient } from '../lib/supabaseClient';
import { arquivoParaBase64, enviarItensXml } from '../services/omsFaturasService';
import { expandirZips } from '../utils/zipNavegador';

const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');
const ACEITO = (x) => x.status === 'queued' || x.status === 'alreadyExists';
const STATUS_CANCELADO = new Set(['CANCELADA', 'SUBSTITUIDA']);

// Envia XMLs de CT-e ao OMS em massa, sem precisar abrir cada fatura:
// lê a chave de cada XML, localiza a fatura no banco pelo chave_cte, agrupa por invoiceId e envia.
export default function XmlMassaOmsCard() {
  const [arquivos, setArquivos] = useState([]);
  const [lido, setLido] = useState(null);
  const [lendo, setLendo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState('');
  const [erro, setErro] = useState('');
  const [resultado, setResultado] = useState(null);

  async function selecionar(fileList) {
    const { arquivos: xmls, avisos } = await expandirZips(fileList, (n) => /\.xml$/i.test(n), 'text/xml');
    setArquivos(xmls);
    setLido(null);
    setResultado(null);
    setErro([xmls.length ? '' : 'Nenhum arquivo XML encontrado na seleção.', ...avisos].filter(Boolean).join(' '));
  }

  async function ler() {
    setLendo(true);
    setErro('');
    setResultado(null);
    try {
      const sb = getSupabaseClient();
      if (!sb) throw new Error('Supabase não configurado.');

      // 1. Lê todos os XMLs e extrai chave_cte
      const porChave = new Map(); // chave_cte -> { arquivo, nome }
      const falhas = [];
      for (let i = 0; i < arquivos.length; i++) {
        const f = arquivos[i];
        if (i % 50 === 0) setProgresso(`Lendo XML ${fmt(i + 1)} de ${fmt(arquivos.length)}...`);
        try {
          const r = lerCteXml(await f.text(), f.name);
          if (!porChave.has(r.chave_cte)) porChave.set(r.chave_cte, { arquivo: f, nome: f.name, chave: r.chave_cte });
        } catch (e) {
          falhas.push(e.message || `${f.name}: XML inválido`);
        }
      }

      const chaves = [...porChave.keys()];
      if (!chaves.length) { setErro('Nenhum CT-e válido encontrado nos arquivos.'); return; }

      // 2. Busca fatura_detalhes por chave_cte em lotes
      setProgresso('Localizando faturas...');
      const detalhes = [];
      for (let i = 0; i < chaves.length; i += 100) {
        const { data, error } = await sb.from('fatura_detalhes')
          .select('fatura_id,chave_cte')
          .in('chave_cte', chaves.slice(i, i + 100))
          .eq('excluido_da_versao', false);
        if (error) throw new Error(`fatura_detalhes: ${error.message}`);
        detalhes.push(...(data || []));
      }

      // chave -> [fatura_id]
      const idsPorChave = new Map();
      detalhes.forEach((d) => {
        const c = String(d.chave_cte || '').replace(/\D/g, '');
        if (!idsPorChave.has(c)) idsPorChave.set(c, []);
        idsPorChave.get(c).push(d.fatura_id);
      });

      // 3. Carrega dados das faturas (status, oms_invoice_id)
      const faturaIds = [...new Set(detalhes.map((d) => d.fatura_id))];
      const faturasPorId = new Map();
      for (let i = 0; i < faturaIds.length; i += 100) {
        const { data, error } = await sb.from('faturas')
          .select('id,numero_fatura,transportadora,status,oms_invoice_id')
          .in('id', faturaIds.slice(i, i + 100));
        if (error) throw new Error(`faturas: ${error.message}`);
        (data || []).forEach((f) => faturasPorId.set(String(f.id), f));
      }

      // 4. Classifica cada XML
      const semFatura = [];   // não encontrado em fatura ativa
      const semOmsId = [];    // fatura sem oms_invoice_id
      const ambiguo = [];     // em mais de uma fatura ativa (usa a primeira)
      const porInvoiceId = new Map(); // oms_invoice_id -> { fatura, itens }

      for (const [chave, item] of porChave) {
        const ids = idsPorChave.get(chave) || [];
        const faturas = ids
          .map((id) => faturasPorId.get(String(id)))
          .filter((f) => f && !STATUS_CANCELADO.has(f.status));

        if (!faturas.length) { semFatura.push(item.nome); continue; }

        if (faturas.length > 1) {
          ambiguo.push({ nome: item.nome, faturas: faturas.map((f) => f.numero_fatura) });
        }
        const fatura = faturas[0];

        if (!fatura.oms_invoice_id) { semOmsId.push({ nome: item.nome, fatura: fatura.numero_fatura }); continue; }

        const key = String(fatura.oms_invoice_id).toLowerCase();
        if (!porInvoiceId.has(key)) porInvoiceId.set(key, { fatura, itens: [] });
        porInvoiceId.get(key).itens.push(item);
      }

      setLido({ porInvoiceId, semFatura, semOmsId, ambiguo, falhas, total: porChave.size });
      setProgresso('');
    } catch (e) {
      setErro(e.message || 'Erro ao processar os XMLs.');
    } finally {
      setLendo(false);
    }
  }

  async function enviar() {
    if (!lido?.porInvoiceId?.size) return;
    setEnviando(true);
    setErro('');
    const grupos = [...lido.porInvoiceId.values()];
    const linhas = [];
    try {
      for (let i = 0; i < grupos.length; i++) {
        const { fatura, itens } = grupos[i];
        const invoiceId = String(fatura.oms_invoice_id).toLowerCase();
        setProgresso(`Fatura ${fatura.numero_fatura} (${i + 1}/${grupos.length})…`);
        const itensComXml = [];
        for (const it of itens) {
          itensComXml.push({ nome: it.nome, chave: it.chave, xml: await arquivoParaBase64(it.arquivo) });
        }
        const r = await enviarItensXml(invoiceId, itensComXml, {
          aoProgredir: (n, t) => setProgresso(`Fatura ${fatura.numero_fatura}: ${n}/${t}…`),
        });
        const aceitos = r.filter(ACEITO).length;
        const rejeitados = r.filter((x) => x.status === 'rejected').length;
        const erros = r.filter((x) => x.status === 'erro').length;
        linhas.push({ fatura: fatura.numero_fatura, transportadora: fatura.transportadora, total: itens.length, aceitos, rejeitados, erros, detalhes: r });
      }
      setResultado(linhas);
    } catch (e) {
      setErro(e.message || 'Erro ao enviar ao OMS.');
      if (linhas.length) setResultado(linhas);
    } finally {
      setEnviando(false);
      setProgresso('');
    }
  }

  const totalProntos = lido ? [...(lido.porInvoiceId?.values() || [])].reduce((s, g) => s + g.itens.length, 0) : 0;
  const ocupado = lendo || enviando;

  return (
    <div style={{ padding: 20, display: 'grid', gap: 12 }}>
      <div style={{ fontSize: 13, color: 'var(--muted)' }}>
        Selecione XMLs de CT-e de qualquer transportadora — misturados. O sistema identifica a chave de cada um, localiza a fatura correspondente e envia ao OMS agrupado por fatura.
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <label>Vários XMLs (ou .zip)<br /><input type="file" accept=".xml,.zip,text/xml,application/xml,application/zip" multiple disabled={ocupado} onChange={(e) => selecionar(e.target.files)} /></label>
        <label>Pasta inteira<br /><input type="file" multiple webkitdirectory="" directory="" disabled={ocupado} onChange={(e) => selecionar(e.target.files)} /></label>
      </div>
      {arquivos.length ? <div style={{ fontSize: 13 }}>{fmt(arquivos.length)} XML(s) selecionado(s).</div> : null}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="secondary" type="button" onClick={ler} disabled={ocupado || !arquivos.length}>{lendo ? 'Lendo…' : 'Ler e conferir'}</button>
        <button className="primary" type="button" onClick={enviar} disabled={ocupado || !totalProntos}>{enviando ? 'Enviando…' : `Enviar ${fmt(totalProntos)} CT-e(s) ao OMS`}</button>
      </div>
      {progresso ? <div style={{ fontSize: 13 }}>{progresso}</div> : null}
      {erro ? <div style={{ fontSize: 13, color: '#b91c1c' }}>{erro}</div> : null}

      {lido ? (
        <div style={{ fontSize: 13, display: 'grid', gap: 8 }}>
          <div>
            <strong>{fmt(lido.porInvoiceId.size)}</strong> fatura(s) localizadas —{' '}
            <strong>{fmt(totalProntos)}</strong> CT-e(s) prontos para enviar ao OMS
            {lido.total !== totalProntos ? ` (de ${fmt(lido.total)} lidos)` : ''}.
          </div>

          {lido.porInvoiceId.size > 0 && (
            <table className="data-table" style={{ width: '100%' }}>
              <thead><tr><th>Fatura</th><th>Transportadora</th><th>CT-es</th></tr></thead>
              <tbody>
                {[...lido.porInvoiceId.values()].map(({ fatura, itens }) => (
                  <tr key={fatura.oms_invoice_id}>
                    <td>{fatura.numero_fatura}</td>
                    <td>{fatura.transportadora}</td>
                    <td>{fmt(itens.length)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {lido.ambiguo.length > 0 && (
            <div style={{ color: '#b45309' }}>
              {fmt(lido.ambiguo.length)} CT-e(s) em mais de uma fatura ativa — foi usada a primeira encontrada:
              <ul style={{ margin: '4px 0 0 18px' }}>
                {lido.ambiguo.slice(0, 10).map((a) => <li key={a.nome}>{a.nome} → faturas: {a.faturas.join(', ')}</li>)}
                {lido.ambiguo.length > 10 && <li>…e mais {lido.ambiguo.length - 10}.</li>}
              </ul>
            </div>
          )}

          {lido.semOmsId.length > 0 && (
            <div style={{ color: '#b45309' }}>
              {fmt(lido.semOmsId.length)} CT-e(s) ignorados — fatura sem Id do OMS (reimporte a planilha Verum):
              <ul style={{ margin: '4px 0 0 18px' }}>
                {lido.semOmsId.slice(0, 10).map((s) => <li key={s.nome}>{s.nome} → fatura {s.fatura}</li>)}
                {lido.semOmsId.length > 10 && <li>…e mais {lido.semOmsId.length - 10}.</li>}
              </ul>
            </div>
          )}

          {lido.semFatura.length > 0 && (
            <div style={{ color: '#b45309' }}>
              {fmt(lido.semFatura.length)} CT-e(s) não encontrados em nenhuma fatura ativa:
              <ul style={{ margin: '4px 0 0 18px' }}>
                {lido.semFatura.slice(0, 10).map((n) => <li key={n}>{n}</li>)}
                {lido.semFatura.length > 10 && <li>…e mais {lido.semFatura.length - 10}.</li>}
              </ul>
            </div>
          )}

          {lido.falhas.length > 0 && (
            <details><summary style={{ color: '#b91c1c' }}>{fmt(lido.falhas.length)} arquivo(s) inválido(s)</summary>
              <ul style={{ margin: '4px 0 0 18px' }}>{lido.falhas.slice(0, 50).map((f) => <li key={f}>{f}</li>)}</ul>
            </details>
          )}
        </div>
      ) : null}

      {resultado ? (
        <div style={{ fontSize: 13 }}>
          <strong>Resultado do envio ao OMS</strong>
          <table className="data-table" style={{ width: '100%', marginTop: 6 }}>
            <thead><tr><th>Fatura</th><th>Transportadora</th><th>Aceitos</th><th>Rejeitados</th><th>Erros</th></tr></thead>
            <tbody>
              {resultado.map((l) => (
                <tr key={l.fatura}>
                  <td>{l.fatura}</td>
                  <td>{l.transportadora}</td>
                  <td style={{ color: l.aceitos ? '#15803d' : undefined }}>{fmt(l.aceitos)}</td>
                  <td style={{ color: l.rejeitados ? '#b91c1c' : undefined }}>{fmt(l.rejeitados)}</td>
                  <td style={{ color: l.erros ? '#b91c1c' : undefined }}>{fmt(l.erros)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {resultado.some((l) => l.rejeitados || l.erros) && (
            <details style={{ marginTop: 8 }}>
              <summary>Detalhes dos não aceitos</summary>
              {resultado.map((l) => {
                const naoAceitos = l.detalhes.filter((d) => !ACEITO(d));
                if (!naoAceitos.length) return null;
                return (
                  <div key={l.fatura} style={{ marginTop: 6 }}>
                    <strong>{l.fatura}</strong>
                    <ul style={{ margin: '2px 0 6px 18px' }}>
                      {naoAceitos.map((d, i) => (
                        <li key={i}>{d.nome}: {d.status}{d.code ? ` (${d.code})` : ''}{d.message ? ` — ${d.message}` : ''}</li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </details>
          )}
          <div style={{ marginTop: 8, color: 'var(--muted)' }}>
            Após o envio dos XMLs, use "Enviar ao OMS" em cada fatura para liberar ao SAP.
          </div>
        </div>
      ) : null}
    </div>
  );
}
