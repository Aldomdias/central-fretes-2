import { useEffect, useState } from 'react';
import { consultarCtesFaltantes, enviarArquivosCte, enviarItensXml } from '../services/omsFaturasService';
import { buscarXmlsParaLinhas, marcarEnviadosAoOms } from '../services/cteXmlOriginalService';
import { chaveDoXml, listarChavesReprocessarDaFatura, registrarChavesParaReprocessar } from '../services/reprocessarChavesService';
import { carregarSessao } from '../utils/authLocal';
import { expandirZips } from '../utils/zipNavegador';

const ROTULO_IMPORT = { queued: 'na fila', processing: 'processando', imported: 'gravado', failed: 'falhou' };
const ROTULO_FILA_ROBO = { PENDENTE: 'na fila do robô (até ~10 min)', ESCRITURADO: 'escriturado, partida gravada', SEM_PARTIDA: 'robô não achou a partida' };
const ACEITO = (x) => x.status === 'queued' || x.status === 'alreadyExists';
const ROTULO_ENVIO = { queued: 'na fila do OMS', alreadyExists: 'OMS já tem (ok)', rejected: 'recusado', erro: 'erro na chamada' };

/** Linhas da fatura sem CT-e no OMS + envio dos XMLs originais (cteProc / procEventoCTe). Nunca altera o arquivo. */
export default function OmsCtesFaltantesPanel({ invoiceId, numeroFatura = '', onArquivosEnviados }) {
  const [aberto, setAberto] = useState(false);
  const [faltantes, setFaltantes] = useState(null);
  const [estado, setEstado] = useState('');
  const [resultado, setResultado] = useState([]);
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [filaRobo, setFilaRobo] = useState([]);

  const atualizarFilaRobo = () => listarChavesReprocessarDaFatura(invoiceId).then(setFilaRobo).catch(() => {});
  useEffect(() => { if (aberto) atualizarFilaRobo(); }, [aberto, invoiceId]); // eslint-disable-line react-hooks/exhaustive-deps

  // XML aceito pela Verum/OMS: a chave vai para a fila do robo de partidas, que reprocessa na ZMMCTE_PED_LOG
  // na rodada seguinte e grava a partida (sem esperar o processamento normal do SAP).
  async function mandarParaRobo(chaves) {
    if (!chaves.length) return '';
    try {
      const sessao = carregarSessao();
      const r = await registrarChavesParaReprocessar(chaves, { omsInvoiceId: invoiceId, numeroFatura, usuario: sessao?.nome || sessao?.email || '' });
      await atualizarFilaRobo();
      if (r.aviso) return ` ${r.aviso}`;
      return r.registradas ? ` ${r.registradas} CT-e(s) na fila do robô de partidas: escritura no SAP e grava a partida em até ~10 min.` : '';
    } catch (e) {
      return ` Fila do robô: ${e.message}`;
    }
  }

  async function atualizar() {
    setOcupado(true); setMsg('');
    try {
      const r = await consultarCtesFaltantes(invoiceId);
      setFaltantes(r.missingCtes); setEstado(r.state || '');
    } catch (e) { setMsg(`OMS: ${e.message}`); } finally { setOcupado(false); }
  }

  async function enviar(evento) {
    const selecionados = Array.from(evento.target.files || []);
    evento.target.value = '';
    if (!selecionados.length) return;
    setOcupado(true); setMsg('Lendo os arquivos...'); setResultado([]);
    try {
      // .zip (XMLs baixados zipados): descompacta e envia cada XML, com os bytes originais.
      const { arquivos, avisos } = await expandirZips(selecionados, (n) => /\.xml$/i.test(n), 'text/xml');
      if (!arquivos.length) { setMsg(avisos.join(' ') || 'Nenhum XML encontrado.'); return; }
      setMsg(`Enviando ${arquivos.length} arquivo(s)...${avisos.length ? ` (${avisos.join(' ')})` : ''}`);
      const chavePorNome = new Map();
      for (const a of arquivos) { try { chavePorNome.set(a.name, chaveDoXml(await a.text())); } catch { /* segue sem a chave */ } }
      const r = await enviarArquivosCte(invoiceId, arquivos, { aoProgredir: (n, t) => setMsg(`Enviados ${n} de ${t}...`) });
      setResultado(r);
      const robo = await mandarParaRobo(r.filter(ACEITO).map((x) => x.chave || x.cteKey || chavePorNome.get(x.nome)).filter(Boolean));
      const rec = r.filter((x) => x.status === 'rejected' || x.status === 'erro').length;
      let local = '';
      if (onArquivosEnviados) {
        const l = await onArquivosEnviados(arquivos).catch(() => null);
        if (l?.importados) local = ` ${l.importados} CT-e(s) fora da base também importado(s) na auditoria.`;
        if (l?.falhas?.length) local += ` Não importados na base: ${l.falhas.join(' | ')}.`;
      }
      await atualizar();
      setMsg((rec ? `${rec} arquivo(s) não foram aceitos. Veja o motivo abaixo.` : 'Arquivos aceitos. Atualize a lista para acompanhar a gravação.') + local + robo + (avisos.length ? ` Zip: ${avisos.join(' ')}` : ''));
    } catch (e) { setMsg(`OMS: ${e.message}`); } finally { setOcupado(false); }
  }

  async function enviarGuardados() {
    setOcupado(true); setResultado([]); setMsg('Procurando XMLs guardados na base...');
    try {
      const achados = await buscarXmlsParaLinhas(faltantes || []);
      if (!achados.length) { setMsg('Nenhum XML guardado casa com as linhas sem CT-e. Envie os arquivos manualmente.'); return; }
      const itens = achados.map((a) => ({ nome: a.nome_arquivo || a.chave_cte, chave: a.chave_cte, xml: a.xml_base64 }));
      const r = await enviarItensXml(invoiceId, itens, { aoProgredir: (n, t) => setMsg(`Enviados ${n} de ${t}...`) });
      setResultado(r);
      await marcarEnviadosAoOms(r.filter(ACEITO).map((x) => x.chave).filter(Boolean));
      const robo = await mandarParaRobo(r.filter(ACEITO).map((x) => x.chave || x.cteKey).filter(Boolean));
      const rec = r.filter((x) => x.status === 'rejected' || x.status === 'erro').length;
      await atualizar();
      setMsg(`${achados.length} XML(s) guardado(s) enviado(s)${rec ? `; ${rec} não aceito(s), veja o motivo abaixo` : ''}. Atualize a lista para acompanhar a gravação.${robo}`);
    } catch (e) { setMsg(`OMS: ${e.message}`); } finally { setOcupado(false); }
  }

  return (
    <div className="hint-box compact" style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>CT-es sem chave no OMS</strong>
        <button className="btn-secondary" disabled={ocupado} onClick={() => { const v = !aberto; setAberto(v); if (v && faltantes == null) atualizar(); }}>
          {aberto ? 'Fechar' : 'Ver / enviar XML'}
        </button>
      </div>
      {aberto && (
        <div style={{ marginTop: 8 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            <button className="btn-secondary" disabled={ocupado} onClick={atualizar}>Atualizar lista</button>
            <label className="btn-primary" style={{ cursor: ocupado ? 'not-allowed' : 'pointer', opacity: ocupado ? 0.6 : 1 }}>
              Enviar XMLs originais (ou .zip)
              <input type="file" accept=".xml,.zip,text/xml,application/xml,application/zip" multiple disabled={ocupado} onChange={enviar} style={{ display: 'none' }} />
            </label>
            <button className="btn-primary" disabled={ocupado || !faltantes?.length} onClick={enviarGuardados} title="Usa os XMLs originais guardados quando o CT-e foi importado na base">Enviar XMLs guardados</button>
            {estado && <span>Situação da fatura no OMS: {estado}</span>}
          </div>
          <p style={{ margin: '0 0 8px', fontSize: 12 }}>
            Envie o arquivo original (cteProc autorizado ou procEventoCTe de cancelamento), sem abrir e salvar de novo: qualquer alteração invalida a assinatura. Pode mandar o .zip baixado: os XMLs de dentro são enviados um a um.
            Depois de "gravado", reenvie o lote da fatura ao OMS.
          </p>
          {msg && <div style={{ marginBottom: 8 }}>{msg}</div>}
          {faltantes && (faltantes.length === 0
            ? <div>Nenhuma linha sem CT-e no OMS.</div>
            : (
              <table className="data-table" style={{ width: '100%', fontSize: 12 }}>
                <thead><tr><th>Número</th><th>Série</th><th>CNPJ emissor</th><th>Importação</th></tr></thead>
                <tbody>
                  {faltantes.map((l, i) => (
                    <tr key={`${l.number}-${l.serie}-${l.issuerCnpj}-${i}`}>
                      <td>{l.number}</td>
                      <td>{l.serie ?? 'qualquer'}</td>
                      <td>{l.issuerCnpj}</td>
                      <td>{l.import ? `${ROTULO_IMPORT[l.import.status] || l.import.status}${l.import.error ? `: ${l.import.error}` : ''}` : 'nada enviado'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          {resultado.length > 0 && (
            <table className="data-table" style={{ width: '100%', fontSize: 12, marginTop: 8 }}>
              <thead><tr><th>Arquivo</th><th>Resultado</th><th>Motivo</th></tr></thead>
              <tbody>
                {resultado.map((r, i) => (
                  <tr key={`${r.nome}-${i}`}>
                    <td>{r.nome}</td>
                    <td>{ROTULO_ENVIO[r.status] || r.status}</td>
                    <td>{r.code ? `${r.code}${r.message ? ` - ${r.message}` : ''}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {filaRobo.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <strong style={{ fontSize: 12 }}>Robô de partidas (escrituração no SAP)</strong>
                <button className="btn-secondary" disabled={ocupado} onClick={atualizarFilaRobo}>Atualizar</button>
              </div>
              <table className="data-table" style={{ width: '100%', fontSize: 12, marginTop: 4 }}>
                <thead><tr><th>CT-e</th><th>Situação</th><th>MIRO</th><th>Tentativas</th><th>Última tentativa</th></tr></thead>
                <tbody>
                  {filaRobo.map((c) => (
                    <tr key={c.chave_cte} title={c.chave_cte}>
                      <td>{c.numero_cte}-{c.serie_cte}</td>
                      <td>{ROTULO_FILA_ROBO[c.status] || c.status}{c.motivo ? ` (${c.motivo})` : ''}</td>
                      <td>{c.miro || '-'}</td>
                      <td>{c.tentativas}</td>
                      <td>{c.ultima_tentativa ? new Date(c.ultima_tentativa).toLocaleString('pt-BR') : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
