import { useEffect, useMemo, useRef, useState } from 'react';
import {
  listarRegras, salvarRegra, excluirRegra,
  resumoPrazosPorTransportadora, listarPrazosCadastrados,
  simularDesempenho,
  listarSolicitacoes, carregarSolicitacao, criarSolicitacao,
  atualizarStatusSolicitacao, gerarArquivoVerum, listarHistorico,
  listarTransportadorasDisponiveis, listarOrigensPorTransportadora,
} from '../services/gestaosPrazosService';
import { simularCalibracao, upsertVigente, listarVigente } from '../services/prazoCalibracaoService';

const UFS_BRASIL = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

const STATUS_SOL = {
  PENDENTE: ['Pendente', 'warning'],
  EM_ANALISE: ['Em análise', 'info'],
  APROVADO: ['Aprovado', 'success'],
  REJEITADO: ['Rejeitado', 'danger'],
  APLICADO: ['Aplicado no Verum', 'neutral'],
};

const STATUS_DESEMP = {
  NO_PRAZO: ['No prazo', 'success'],
  ATRASADO: ['Entregue com atraso', 'danger'],
  EM_TRANSITO_NO_PRAZO: ['Em trânsito — ok', 'info'],
  EM_TRANSITO_ATRASADO: ['Em trânsito — atrasado', 'warning'],
  SEM_REGRA: ['Sem regra configurada', 'neutral'],
};

const num = (v, c = 0) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
const dataBr = (v) => { if (!v) return '-'; const d = new Date(`${String(v).slice(0, 10)}T12:00:00`); return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString('pt-BR'); };
const dataHoraBr = (v) => { if (!v) return '-'; try { return new Date(v).toLocaleString('pt-BR'); } catch { return '-'; } };

function Badge({ tipo, valor }) {
  const mapa = tipo === 'sol' ? STATUS_SOL : STATUS_DESEMP;
  const [label, tone] = mapa[valor] || [valor || '-', 'neutral'];
  return <span className={`tracking-prazo-badge ${tone}`}>{label}</span>;
}

const REGRA_VAZIA = { transportadora: '', nome_cd: '', uf_origem: '', uf_destino: '', prazo_base_dias: 1, dias_expedicao: 1, acrescimo_apos_almoco: false, dias_adicionais: 0, vigencia_inicio: '', vigencia_fim: '', descricao: '', ativo: true };

function FormRegra({ regra = REGRA_VAZIA, onSalvar, onCancelar, salvando, transportadoras = [] }) {
  const [form, setForm] = useState(regra);
  const [origensForm, setOrigensForm] = useState([]);
  const [carregandoOrigens, setCarregandoOrigens] = useState(false);

  const set = (campo, valor) => setForm((f) => ({ ...f, [campo]: valor }));

  async function mudarTransportadora(transp) {
    setForm((f) => ({ ...f, transportadora: transp, nome_cd: '', uf_origem: '' }));
    setOrigensForm([]);
    if (!transp) return;
    setCarregandoOrigens(true);
    try {
      const orig = await listarOrigensPorTransportadora(transp);
      setOrigensForm(orig);
    } catch { /* silencioso */ }
    finally { setCarregandoOrigens(false); }
  }

  // Ao editar uma regra existente, pré-carrega as origens da transportadora
  useEffect(() => {
    if (regra.transportadora) mudarTransportadora(regra.transportadora);
  }, []);

  function selecionarOrigem(label) {
    const origem = origensForm.find((o) => o.label === label);
    if (origem) setForm((f) => ({ ...f, nome_cd: origem.cidade, uf_origem: origem.uf }));
    else setForm((f) => ({ ...f, nome_cd: '', uf_origem: '' }));
  }

  const origemSelecionada = origensForm.find((o) => o.cidade === form.nome_cd && o.uf === form.uf_origem);
  const labelOrigem = origemSelecionada?.label || (form.nome_cd && form.uf_origem ? `${form.nome_cd} (${form.uf_origem})` : '');

  return (
    <div className="panel-card" style={{ marginBottom: 16 }}>
      <strong style={{ display: 'block', marginBottom: 12 }}>{regra.id ? 'Editar regra' : 'Nova regra'}</strong>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>

        <label className="field">
          <span>Transportadora *</span>
          <input
            list="transp-datalist"
            value={form.transportadora}
            onChange={(e) => mudarTransportadora(e.target.value)}
            onBlur={(e) => { if (transportadoras.length && !transportadoras.includes(e.target.value)) mudarTransportadora(''); }}
            placeholder={transportadoras.length ? 'Digite para buscar...' : 'Carregando...'}
            disabled={!transportadoras.length}
            autoComplete="off"
          />
          <datalist id="transp-datalist">
            {transportadoras.map((t) => <option key={t} value={t} />)}
          </datalist>
        </label>

        <label className="field">
          <span>Origem *</span>
          <select value={labelOrigem} onChange={(e) => selecionarOrigem(e.target.value)} disabled={!form.transportadora || carregandoOrigens}>
            <option value="">
              {!form.transportadora ? 'Selecione a transportadora primeiro' : carregandoOrigens ? 'Carregando origens...' : origensForm.length ? 'Selecione a origem...' : 'Nenhuma origem encontrada'}
            </option>
            {origensForm.map((o) => <option key={o.label} value={o.label}>{o.label}</option>)}
          </select>
        </label>

        <label className="field">
          <span>UF Destino <small style={{ color: '#888' }}>(vazio = todas)</small></span>
          <select value={form.uf_destino} onChange={(e) => set('uf_destino', e.target.value)}>
            <option value="">Todas as UFs</option>
            {UFS_BRASIL.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
          </select>
        </label>

        <label className="field"><span>Prazo base (dias) *</span><input type="number" min={0} value={form.prazo_base_dias} onChange={(e) => set('prazo_base_dias', e.target.value)} /></label>
        <label className="field"><span>Dias de expedição</span><input type="number" min={0} max={5} value={form.dias_expedicao} onChange={(e) => set('dias_expedicao', e.target.value)} /></label>
        <label className="field"><span>Dias adicionais (ex: Black Friday)</span><input type="number" min={0} value={form.dias_adicionais} onChange={(e) => set('dias_adicionais', e.target.value)} /></label>
        <label className="field"><span>Vigência início</span><input type="date" value={form.vigencia_inicio} onChange={(e) => set('vigencia_inicio', e.target.value)} /></label>
        <label className="field"><span>Vigência fim</span><input type="date" value={form.vigencia_fim} onChange={(e) => set('vigencia_fim', e.target.value)} /></label>
        <label className="field" style={{ gridColumn: '1 / -1' }}><span>Descrição / motivo</span><input value={form.descricao} onChange={(e) => set('descricao', e.target.value)} placeholder="Ex: Black Friday 2026, ajuste sazonal..." /></label>

        <label className="field" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input type="checkbox" checked={form.acrescimo_apos_almoco} onChange={(e) => set('acrescimo_apos_almoco', e.target.checked)} />
          <span>+1 dia se pedido depois do almoço</span>
        </label>
        <label className="field" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input type="checkbox" checked={form.ativo} onChange={(e) => set('ativo', e.target.checked)} />
          <span>Regra ativa</span>
        </label>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button className="btn-primary" type="button" onClick={() => onSalvar(form)} disabled={salvando || !form.transportadora || !form.nome_cd}>{salvando ? 'Salvando...' : 'Salvar regra'}</button>
        <button className="btn-secondary" type="button" onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  );
}

// ─── Aba Calibração OTD ──────────────────────────────────────────────────────
const STATUS_VIGENTE = {
  PENDENTE_VERUM: ['Pendente envio', 'warning'],
  ENVIADO_VERUM:  ['Enviado ao Verum', 'success'],
  ERRO_VERUM:     ['Erro no envio', 'danger'],
  SEM_ROTA:       ['Sem rota na tabela', 'neutral'],
  MANUAL:         ['Manual', 'info'],
};

function BadgeVigente({ status }) {
  const [label, tone] = STATUS_VIGENTE[status] || [status || '—', 'neutral'];
  return <span className={`tracking-prazo-badge ${tone}`}>{label}</span>;
}

function AbaCalibracao() {
  const [filtros, setFiltros] = useState({ transportadora: '', cidadeOrigem: '', cidadeDestino: '', metaOtd: 95, janelaDias: 30, amostraMinima: 30 });
  const [resultados, setResultados] = useState([]);
  const [detalhe, setDetalhe] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [vigente, setVigente] = useState([]);
  const [salvando, setSalvando] = useState(false);
  const [msgSalvo, setMsgSalvo] = useState('');
  const [progresso, setProgresso] = useState(null); // { atual, total, nome }

  useEffect(() => { carregarVigente(); }, []);

  async function carregarVigente() {
    try { setVigente(await listarVigente()); } catch { /* silencioso */ }
  }

  async function salvarVigente() {
    setSalvando(true); setMsgSalvo('');
    try {
      await upsertVigente(resultados, { metaOtd: filtros.metaOtd, janelaDias: filtros.janelaDias, geradoPor: 'MANUAL' });
      setMsgSalvo(`${resultados.length} rota(s) salva(s) como vigente.`);
      await carregarVigente();
    } catch (e) { setMsgSalvo(`Erro: ${e.message}`); }
    finally { setSalvando(false); }
  }

  async function rodar() {
    setCarregando(true); setErro(''); setDetalhe(null); setProgresso(null);
    try {
      const r = await simularCalibracao({
        ...filtros,
        onProgresso: filtros.transportadora ? null
          : (atual, total, nome) => setProgresso({ atual, total, nome }),
      });
      setResultados(r);
      if (!r.length) setErro('Nenhuma rota com amostra suficiente no período.');
    } catch (e) { setErro(e.message); }
    finally { setCarregando(false); setProgresso(null); }
  }

  function isDetalheAtivo(r) {
    return detalhe?.transportadora === r.transportadora &&
           detalhe?.cidadeOrigem === r.cidadeOrigem &&
           detalhe?.cidadeDestino === r.cidadeDestino;
  }

  function acaoLabel(r) {
    if (!r.prazoRecomendadoDu || !r.prazoContratadoDu) return { label: '—', cor: 'var(--color-text-muted)' };
    if (r.prazoRecomendadoDu < r.prazoContratadoDu) return { label: `↓ Reduzir para ${r.prazoRecomendadoDu} du`, cor: 'var(--color-success)' };
    if (r.prazoRecomendadoDu > r.prazoContratadoDu) return { label: `↑ Aumentar para ${r.prazoRecomendadoDu} du`, cor: 'var(--color-danger)' };
    return { label: '✓ Manter', cor: 'var(--color-success)' };
  }

  return (
    <div>
      <p style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: 12 }}>
        Fonte: API de NFs entregues (B2C) · atualizada diariamente · inclui em trânsito sem baixa
      </p>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 16 }}>
        <label className="field" style={{ flex: '1 1 200px' }}>
          <span>Transportadora</span>
          <input value={filtros.transportadora} onChange={(e) => setFiltros((f) => ({ ...f, transportadora: e.target.value }))} placeholder="Todas" />
        </label>
        <label className="field" style={{ flex: '1 1 160px' }}>
          <span>Cidade Origem</span>
          <input value={filtros.cidadeOrigem} onChange={(e) => setFiltros((f) => ({ ...f, cidadeOrigem: e.target.value }))} placeholder="Todas (ex: Itajaí)" />
        </label>
        <label className="field" style={{ flex: '1 1 160px' }}>
          <span>Cidade Destino</span>
          <input value={filtros.cidadeDestino} onChange={(e) => setFiltros((f) => ({ ...f, cidadeDestino: e.target.value }))} placeholder="Todas (ex: São Paulo)" />
        </label>
        <label className="field" style={{ width: 85 }}>
          <span>Meta OTD %</span>
          <input type="number" min={50} max={100} value={filtros.metaOtd} onChange={(e) => setFiltros((f) => ({ ...f, metaOtd: e.target.value }))} />
        </label>
        <label className="field" style={{ width: 90 }}>
          <span>Janela (dias)</span>
          <input type="number" min={7} max={180} value={filtros.janelaDias} onChange={(e) => setFiltros((f) => ({ ...f, janelaDias: e.target.value }))} />
        </label>
        <label className="field" style={{ width: 100 }}>
          <span>Amostra mín.</span>
          <input type="number" min={5} value={filtros.amostraMinima} onChange={(e) => setFiltros((f) => ({ ...f, amostraMinima: e.target.value }))} />
        </label>
        <button className="btn-primary" onClick={rodar} disabled={carregando} type="button">
          {carregando ? 'Calculando...' : 'Calcular'}
        </button>
        {resultados.length > 0 && (
          <button className="btn-secondary" onClick={salvarVigente} disabled={salvando} type="button"
              title="Salva o resultado como prazo vigente (não envia ao Verum ainda)">
            {salvando ? 'Salvando...' : 'Salvar como vigente'}
          </button>
        )}
      </div>

      {progresso && (
        <p style={{ fontSize: 13, color: 'var(--color-text-muted)', margin: '8px 0' }}>
          Calculando {progresso.atual}/{progresso.total} — <strong>{progresso.nome}</strong>
        </p>
      )}
      {erro && <p className="msg-error">{erro}</p>}
      {msgSalvo && <p style={{ fontSize: 13, color: msgSalvo.startsWith('Erro') ? 'var(--color-danger)' : 'var(--color-success)', marginBottom: 8 }}>{msgSalvo}</p>}

      {resultados.length > 0 && (
        <p style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: 8 }}>
          {resultados.length} rota(s) calculada(s)
        </p>
      )}

      {resultados.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="tracking-prazos-table">
            <thead>
              <tr>
                <th>Transportadora</th>
                <th>CD</th>
                <th>Origem</th>
                <th>Destino</th>
                <th style={{ textAlign: 'right' }}>Entregas</th>
                <th style={{ textAlign: 'right' }}>Contratado</th>
                <th style={{ textAlign: 'right' }}>Recomendado</th>
                <th style={{ textAlign: 'right' }}>OTD</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {resultados.map((r, i) => {
                const acao = acaoLabel(r);
                return (
                  <tr key={i} style={{ cursor: 'pointer', background: isDetalheAtivo(r) ? 'var(--color-surface-alt, #f5f7fa)' : undefined }}
                      onClick={() => setDetalhe(isDetalheAtivo(r) ? null : r)}>
                    <td style={{ fontSize: 13 }}>{r.transportadora}</td>
                    <td style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>{r.cdOrigem || '—'}</td>
                    <td>{r.cidadeOrigem || '—'}</td>
                    <td>{r.cidadeDestino || '—'} <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>{r.ufDestino}</span></td>
                    <td style={{ textAlign: 'right' }}>{r.totalEntregas.toLocaleString('pt-BR')}</td>
                    <td style={{ textAlign: 'right', color: 'var(--color-text-muted)' }}>
                      {r.prazoContratadoDu ? `${r.prazoContratadoDu} du` : '—'}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>
                      {r.prazoRecomendadoDu ? `${r.prazoRecomendadoDu} du` : '—'}
                    </td>
                    <td style={{ textAlign: 'right', color: r.otdComRecomendado >= filtros.metaOtd ? 'var(--color-success)' : 'var(--color-danger)', fontWeight: 600 }}>
                      {r.otdComRecomendado}%
                    </td>
                    <td style={{ fontSize: 12, color: acao.cor, fontWeight: 500 }}>{acao.label}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {detalhe && (
        <div style={{ marginTop: 20, padding: 16, background: 'var(--color-surface)', borderRadius: 8, border: '1px solid var(--color-border)' }}>
          <h4 style={{ margin: '0 0 4px' }}>
            {detalhe.transportadora} · {detalhe.cidadeOrigem} → {detalhe.cidadeDestino}
          </h4>
          {detalhe.prazoContratadoDu && (
            <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--color-text-muted)' }}>
              Prazo contratado atual: <strong>{detalhe.prazoContratadoDu} du</strong> · Recomendado: <strong>{detalhe.prazoRecomendadoDu} du</strong> para {detalhe.otdComRecomendado}% OTD
            </p>
          )}
          <table className="tracking-prazos-table">
            <thead>
              <tr>
                <th>Prazo (du)</th>
                <th style={{ textAlign: 'right' }}>Entregas no dia</th>
                <th style={{ textAlign: 'right' }}>Acumulado</th>
                <th style={{ textAlign: 'right' }}>OTD</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {(detalhe.otdPorPrazo || []).map((linha, i) => {
                const isContratado = linha.du === detalhe.prazoContratadoDu;
                const isRecomendado = linha.du === detalhe.prazoRecomendadoDu;
                return (
                  <tr key={i} style={{ background: isRecomendado ? 'var(--color-success-bg, #e6f4ea)' : isContratado ? 'var(--color-info-bg, #e8f4fd)' : undefined, fontWeight: (isRecomendado || isContratado) ? 700 : undefined }}>
                    <td>{linha.du} du</td>
                    <td style={{ textAlign: 'right' }}>{linha.qtd?.toLocaleString('pt-BR')}</td>
                    <td style={{ textAlign: 'right' }}>{linha.no_prazo?.toLocaleString('pt-BR')}</td>
                    <td style={{ textAlign: 'right', color: linha.otd_pct >= Number(filtros.metaOtd) ? 'var(--color-success)' : 'var(--color-danger)' }}>
                      {linha.otd_pct}%
                    </td>
                    <td style={{ fontSize: 11 }}>
                      {isRecomendado && !isContratado && '← recomendado'}
                      {isContratado && !isRecomendado && '← contratado atual'}
                      {isRecomendado && isContratado && '← contratado = recomendado'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ─── Prazos vigentes (salvos pelo robô ou manualmente) ─── */}
      {vigente.length > 0 && (
        <div style={{ marginTop: 32 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
            <h4 style={{ margin: 0 }}>Prazos Vigentes</h4>
            <span style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
              {vigente.length} rota(s) · tabela separada das tabelas oficiais · robô só altera prazo
            </span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="tracking-prazos-table">
              <thead>
                <tr>
                  <th>Transportadora</th>
                  <th>Origem</th>
                  <th>Destino</th>
                  <th style={{ textAlign: 'right' }}>Oficial (du)</th>
                  <th style={{ textAlign: 'right' }}>Calibrado (du)</th>
                  <th style={{ textAlign: 'right' }}>OTD</th>
                  <th>Status</th>
                  <th style={{ fontSize: 11 }}>Referência</th>
                </tr>
              </thead>
              <tbody>
                {vigente.map((v, i) => (
                  <tr key={i}>
                    <td style={{ fontSize: 12 }}>{v.transportadora}</td>
                    <td>{v.cidade_origem}</td>
                    <td>{v.cidade_destino} <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>{v.uf_destino}</span></td>
                    <td style={{ textAlign: 'right', color: 'var(--color-text-muted)' }}>{v.prazo_oficial_du ?? '—'}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600,
                        color: v.prazo_calibrado_du < v.prazo_oficial_du ? 'var(--color-success)'
                             : v.prazo_calibrado_du > v.prazo_oficial_du ? 'var(--color-danger)' : undefined }}>
                      {v.prazo_calibrado_du ?? '—'}
                    </td>
                    <td style={{ textAlign: 'right' }}>{v.otd_com_calibrado ? `${v.otd_com_calibrado}%` : '—'}</td>
                    <td><BadgeVigente status={v.status} /></td>
                    <td style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>{v.data_referencia} · {v.gerado_por}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function GestaosPrazosPage() {
  const [aba, setAba] = useState('prazos');

  // ── Prazos cadastrados ─────────────────────────────────────────────
  const [resumoPrazos, setResumoPrazos] = useState([]);
  const [detalheTransp, setDetalheTransp] = useState(null);
  const [itensPrazos, setItensPrazos] = useState([]);
  const [filtroPrazo, setFiltroPrazo] = useState({ transportadora: '', canal: '', uf: '' });
  const [carregandoPrazos, setCarregandoPrazos] = useState(false);
  const [errosPrazos, setErroPrazos] = useState('');

  async function carregarResumoPrazos() {
    setCarregandoPrazos(true); setErroPrazos('');
    try { setResumoPrazos(await resumoPrazosPorTransportadora()); }
    catch (e) { setErroPrazos(e.message); }
    finally { setCarregandoPrazos(false); }
  }

  async function abrirDetalheTransp(transportadora) {
    setDetalheTransp(transportadora); setItensPrazos([]);
    try {
      const itens = await listarPrazosCadastrados({ transportadora, canal: filtroPrazo.canal, ufOrigem: filtroPrazo.uf });
      setItensPrazos(itens);
    } catch (e) { setErroPrazos(e.message); }
  }

  function exportarPrazos() {
    const cols = ['transportadora', 'canal', 'uf_origem', 'cidade_origem', 'uf_destino', 'cidade_destino', 'prazo'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.join(';'), ...itensPrazos.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv' }));
    a.download = `prazos-${detalheTransp || 'todos'}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); URL.revokeObjectURL(a.href);
  }

  useEffect(() => { if (aba === 'prazos') carregarResumoPrazos(); }, [aba]);

  // ── Desempenho ─────────────────────────────────────────────────────
  const [filtroDesemp, setFiltroDesemp] = useState({ diasHistorico: 90, transportadora: '', ufOrigem: '' });
  const [desemp, setDesemp] = useState({ linhas: [], rankingTransportadoras: [] });
  const [carregandoDesemp, setCarregandoDesemp] = useState(false);
  const [erroDesemp, setErroDesemp] = useState('');
  const [abaDesemp, setAbaDesemp] = useState('ranking');
  const [filtroStatusDesemp, setFiltroStatusDesemp] = useState('');

  async function rodarSimulacao() {
    setCarregandoDesemp(true); setErroDesemp('');
    try { setDesemp(await simularDesempenho(filtroDesemp)); }
    catch (e) { setErroDesemp(e.message); }
    finally { setCarregandoDesemp(false); }
  }

  const linhasFiltradas = useMemo(() => {
    if (!filtroStatusDesemp) return desemp.linhas;
    return desemp.linhas.filter((l) => l.status_proprio === filtroStatusDesemp);
  }, [desemp.linhas, filtroStatusDesemp]);

  const kpisDesemp = useMemo(() => {
    const ls = desemp.linhas;
    return {
      total: ls.length,
      no_prazo: ls.filter((l) => l.status_proprio === 'NO_PRAZO').length,
      atrasados: ls.filter((l) => l.status_proprio === 'ATRASADO').length,
      em_transito_atrasado: ls.filter((l) => l.status_proprio === 'EM_TRANSITO_ATRASADO').length,
      sem_regra: ls.filter((l) => l.status_proprio === 'SEM_REGRA').length,
    };
  }, [desemp.linhas]);

  // ── Solicitações ───────────────────────────────────────────────────
  const [solicitacoes, setSolicitacoes] = useState([]);
  const [solDetalhe, setSolDetalhe] = useState(null);
  const [carregandoSol, setCarregandoSol] = useState(false);
  const [erroSol, setErroSol] = useState('');
  const [filtroSol, setFiltroSol] = useState({ transportadora: '', status: '' });
  const [novaSol, setNovaSol] = useState(null);
  const [salvandoSol, setSalvandoSol] = useState(false);
  const [abaModalSol, setAbaModalSol] = useState('detalhes');

  async function carregarSolicitacoes() {
    setCarregandoSol(true); setErroSol('');
    try { setSolicitacoes(await listarSolicitacoes(filtroSol)); }
    catch (e) { setErroSol(e.message); }
    finally { setCarregandoSol(false); }
  }

  async function abrirSolicitacao(id) {
    try { setSolDetalhe(await carregarSolicitacao(id)); setAbaModalSol('detalhes'); }
    catch (e) { setErroSol(e.message); }
  }

  async function mudarStatusSol(id, status, obs) {
    try {
      await atualizarStatusSolicitacao(id, { status, observacaoInterna: obs, usuario: 'Equipe AMD' });
      await carregarSolicitacoes();
      if (solDetalhe?.id === id) setSolDetalhe((d) => ({ ...d, status }));
    } catch (e) { setErroSol(e.message); }
  }

  async function baixarVerum(id) {
    try {
      const csv = await gerarArquivoVerum(id);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv' }));
      a.download = `verum-prazos-${id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { setErroSol(e.message); }
  }

  useEffect(() => { if (aba === 'solicitacoes') carregarSolicitacoes(); }, [aba]);

  // ── Regras / Configuração ──────────────────────────────────────────
  const [regras, setRegras] = useState([]);
  const [editandoRegra, setEditandoRegra] = useState(null);
  const [novaRegra, setNovaRegra] = useState(false);
  const [salvandoRegra, setSalvandoRegra] = useState(false);
  const [erroRegras, setErroRegras] = useState('');
  const [transportadorasOpcoes, setTransportadorasOpcoes] = useState([]);
  const [carregandoOpcoes, setCarregandoOpcoes] = useState(false);

  async function carregarRegras() {
    try { setRegras(await listarRegras()); }
    catch (e) { setErroRegras(e.message); }
  }

  async function carregarOpcoes() {
    if (carregandoOpcoes || transportadorasOpcoes.length) return;
    setCarregandoOpcoes(true);
    try {
      setTransportadorasOpcoes(await listarTransportadorasDisponiveis());
    } catch (e) { setErroRegras(`Erro ao carregar transportadoras: ${e.message}`); }
    finally { setCarregandoOpcoes(false); }
  }

  async function salvarRegraHandler(form) {
    setSalvandoRegra(true); setErroRegras('');
    try {
      await salvarRegra(form);
      await carregarRegras();
      setEditandoRegra(null); setNovaRegra(false);
    } catch (e) { setErroRegras(e.message); }
    finally { setSalvandoRegra(false); }
  }

  async function excluirRegraHandler(id) {
    if (!window.confirm('Excluir esta regra?')) return;
    try { await excluirRegra(id); await carregarRegras(); }
    catch (e) { setErroRegras(e.message); }
  }

  // Carrega opções dos selects uma vez ao montar (não aguarda o usuário chegar na aba)
  useEffect(() => { carregarOpcoes(); }, []);

  useEffect(() => {
    if (aba === 'configuracao') carregarRegras();
  }, [aba]);

  return (
    <div className="page-shell">
      <header className="page-top">
        <div className="page-header">
          <div className="amd-mini-brand">AMD Log • Gestão operacional</div>
          <h1>Gestão de Prazos de Entrega</h1>
          <p>Visualize os prazos cadastrados, analise o desempenho real das transportadoras e gerencie solicitações de alteração com rastreabilidade completa.</p>
        </div>
      </header>

      <nav className="tracking-prazos-tabs" aria-label="Módulo de prazos">
        <button className={aba === 'prazos' ? 'active' : ''} onClick={() => setAba('prazos')} type="button">Prazos Cadastrados</button>
        <button className={aba === 'desempenho' ? 'active' : ''} onClick={() => setAba('desempenho')} type="button">Desempenho Real</button>
        <button className={aba === 'solicitacoes' ? 'active' : ''} onClick={() => setAba('solicitacoes')} type="button">Solicitações</button>
        <button className={aba === 'calibracao' ? 'active' : ''} onClick={() => setAba('calibracao')} type="button">Calibração OTD</button>
        <button className={aba === 'configuracao' ? 'active' : ''} onClick={() => setAba('configuracao')} type="button">Configuração</button>
      </nav>

      {/* ═══ ABA: PRAZOS CADASTRADOS ═══ */}
      {aba === 'prazos' && (
        <div>
          {errosPrazos && <div className="sim-alert error">{errosPrazos}</div>}
          {!detalheTransp ? (
            <section className="table-card">
              <div className="tracking-prazos-table-head">
                <div>
                  <strong>Resumo de prazos por transportadora</strong>
                  <small>Prazos atualmente cadastrados no sistema. Clique numa transportadora para ver detalhes e baixar.</small>
                </div>
                <button className="btn-secondary" type="button" onClick={carregarResumoPrazos} disabled={carregandoPrazos}>{carregandoPrazos ? 'Carregando...' : 'Atualizar'}</button>
              </div>
              <div className="tracking-prazos-table-wrap">
                <table>
                  <thead><tr><th>Transportadora</th><th>Canais</th><th>Origens (UF)</th><th>Destinos (UF)</th><th>Total rotas</th><th>Prazo mín.</th><th>Prazo máx.</th><th>Prazo médio</th><th></th></tr></thead>
                  <tbody>
                    {resumoPrazos.map((r) => (
                      <tr key={r.transportadora}>
                        <td><strong>{r.transportadora}</strong></td>
                        <td>{r.canais || '-'}</td>
                        <td>{num(r.total_origens)}</td>
                        <td>{num(r.total_destinos)}</td>
                        <td>{num(r.total_rotas)}</td>
                        <td>{r.prazo_minimo} d</td>
                        <td>{r.prazo_maximo} d</td>
                        <td><strong>{r.prazo_medio} d</strong></td>
                        <td><button className="tracking-link" type="button" onClick={() => abrirDetalheTransp(r.transportadora)}>Ver rotas →</button></td>
                      </tr>
                    ))}
                    {!resumoPrazos.length && !carregandoPrazos && <tr><td colSpan={9} className="empty">Nenhuma transportadora com prazos cadastrados.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <section className="table-card">
              <div className="tracking-prazos-table-head">
                <div>
                  <strong>Prazos: {detalheTransp}</strong>
                  <small>{num(itensPrazos.length)} rotas cadastradas</small>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn-secondary" type="button" onClick={exportarPrazos} disabled={!itensPrazos.length}>Baixar CSV</button>
                  <button className="btn-secondary" type="button" onClick={() => { setDetalheTransp(null); setItensPrazos([]); }}>← Voltar</button>
                </div>
              </div>
              <div className="tracking-prazos-table-wrap">
                <table>
                  <thead><tr><th>Canal</th><th>UF Origem</th><th>Cidade Origem</th><th>UF Destino</th><th>Cidade Destino</th><th>Prazo (dias)</th></tr></thead>
                  <tbody>
                    {itensPrazos.map((r, i) => (
                      <tr key={i}>
                        <td>{r.canal || '-'}</td>
                        <td>{r.uf_origem || '-'}</td>
                        <td>{r.cidade_origem || '-'}</td>
                        <td>{r.uf_destino || '-'}</td>
                        <td>{r.cidade_destino || '-'}</td>
                        <td><strong>{r.prazo} d</strong></td>
                      </tr>
                    ))}
                    {!itensPrazos.length && <tr><td colSpan={6} className="empty">Carregando...</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ═══ ABA: DESEMPENHO REAL ═══ */}
      {aba === 'desempenho' && (
        <div>
          <section className="panel-card tracking-prazos-filtros">
            <label className="field">Período<select value={filtroDesemp.diasHistorico} onChange={(e) => setFiltroDesemp((f) => ({ ...f, diasHistorico: Number(e.target.value) }))}><option value={30}>Últimos 30 dias</option><option value={60}>Últimos 60 dias</option><option value={90}>Últimos 90 dias</option><option value={180}>Últimos 6 meses</option></select></label>
            <label className="field">Transportadora<input value={filtroDesemp.transportadora} onChange={(e) => setFiltroDesemp((f) => ({ ...f, transportadora: e.target.value }))} placeholder="Todas" /></label>
            <label className="field">UF Origem<input value={filtroDesemp.ufOrigem} onChange={(e) => setFiltroDesemp((f) => ({ ...f, ufOrigem: e.target.value.toUpperCase() }))} placeholder="Todas" maxLength={2} /></label>
            <button className="btn-primary" type="button" onClick={rodarSimulacao} disabled={carregandoDesemp}>{carregandoDesemp ? 'Simulando...' : 'Simular desempenho'}</button>
          </section>

          {erroDesemp && <div className="sim-alert error">{erroDesemp}</div>}

          {desemp.linhas.length > 0 && (
            <>
              <div className="tracking-prazos-kpis">
                <article><span>Total analisados</span><strong>{num(kpisDesemp.total)}</strong><small>CT-es com regra de prazo</small></article>
                <article className="success"><span>No prazo</span><strong>{num(kpisDesemp.no_prazo)}</strong><small>{num(kpisDesemp.total ? (kpisDesemp.no_prazo / (kpisDesemp.no_prazo + kpisDesemp.atrasados)) * 100 : 0, 1)}% aderência</small></article>
                <article className="danger"><span>Entregues com atraso</span><strong>{num(kpisDesemp.atrasados)}</strong></article>
                <article className="warning"><span>Em trânsito — atrasados</span><strong>{num(kpisDesemp.em_transito_atrasado)}</strong></article>
                {kpisDesemp.sem_regra > 0 && <article className="neutral"><span>Sem regra configurada</span><strong>{num(kpisDesemp.sem_regra)}</strong><small>Configure na aba Configuração</small></article>}
              </div>

              <nav className="tracking-prazos-tabs" style={{ marginTop: 16 }} aria-label="Visão desempenho">
                <button className={abaDesemp === 'ranking' ? 'active' : ''} onClick={() => setAbaDesemp('ranking')} type="button">Por transportadora</button>
                <button className={abaDesemp === 'ctes' ? 'active' : ''} onClick={() => setAbaDesemp('ctes')} type="button">CT-es individual</button>
              </nav>

              {abaDesemp === 'ranking' && (
                <section className="table-card">
                  <div className="tracking-prazos-table-wrap">
                    <table>
                      <thead><tr><th>Transportadora</th><th>Total</th><th>No prazo</th><th>Atrasados</th><th>Em trânsito ok</th><th>Em trânsito atrasado</th><th>Sem regra</th><th>Aderência</th><th>Atraso médio</th></tr></thead>
                      <tbody>
                        {desemp.rankingTransportadoras.map((r) => (
                          <tr key={r.transportadora}>
                            <td><strong>{r.transportadora}</strong></td>
                            <td>{num(r.total)}</td>
                            <td className="success">{num(r.no_prazo)}</td>
                            <td className={r.atrasados ? 'delay' : ''}>{num(r.atrasados)}</td>
                            <td>{num(r.em_transito_ok)}</td>
                            <td className={r.em_transito_atrasado ? 'delay' : ''}>{num(r.em_transito_atrasado)}</td>
                            <td>{num(r.sem_regra)}</td>
                            <td><strong className={r.aderencia_pct < 80 ? 'delay' : ''}>{r.aderencia_pct == null ? '-' : `${num(r.aderencia_pct, 1)}%`}</strong></td>
                            <td>{r.desvio_medio ? `+${r.desvio_medio} d` : '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {abaDesemp === 'ctes' && (
                <section className="table-card">
                  <div className="tracking-prazos-table-head">
                    <div><strong>CT-es individuais</strong><small>Comparativo: prazo nosso × data de entrega real</small></div>
                    <label className="field">
                      Filtrar status
                      <select value={filtroStatusDesemp} onChange={(e) => setFiltroStatusDesemp(e.target.value)}>
                        <option value="">Todos</option>
                        {Object.entries(STATUS_DESEMP).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
                      </select>
                    </label>
                    <span>{num(linhasFiltradas.length)} registros</span>
                  </div>
                  <div className="tracking-prazos-table-wrap">
                    <table>
                      <thead><tr><th>Status (nosso)</th><th>Transportadora</th><th>Origem</th><th>Destino</th><th>Data embarque</th><th>Data esperada (nosso)</th><th>Data entrega</th><th>Desvio</th><th>Previsão Verum</th></tr></thead>
                      <tbody>
                        {linhasFiltradas.slice(0, 500).map((row) => (
                          <tr key={row.id}>
                            <td><Badge tipo="desemp" valor={row.status_proprio} /></td>
                            <td>{row.transportadora || '-'}</td>
                            <td>{row.cidade_origem || '-'}/{row.uf_origem || '-'}</td>
                            <td>{row.cidade_destino || '-'}/{row.uf_destino || '-'}</td>
                            <td>{dataBr(row.data_transporte)}</td>
                            <td><strong>{dataBr(row.data_esperada_propria)}</strong></td>
                            <td title={row.fonte_entrega === 'API_TRANSPORTE' ? 'Data de entrega vinda do Transporte (NFs entregues); o tracking esta sem entrega' : undefined}>
                              {dataBr(row.data_entrega)}{row.fonte_entrega === 'API_TRANSPORTE' && <small> (Transporte)</small>}
                            </td>
                            <td className={row.desvio_proprio > 0 ? 'delay' : ''}>{row.desvio_proprio == null ? '-' : `${row.desvio_proprio > 0 ? '+' : ''}${row.desvio_proprio} d`}</td>
                            <td>{dataBr(row.previsao_cliente)}</td>
                          </tr>
                        ))}
                        {!linhasFiltradas.length && <tr><td colSpan={9} className="empty">Nenhum CT-e neste filtro.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}

          {!desemp.linhas.length && !carregandoDesemp && (
            <div className="panel-card" style={{ textAlign: 'center', color: '#666', padding: 40 }}>
              Configure as regras na aba Configuração, selecione os filtros e clique em Simular desempenho.
            </div>
          )}
        </div>
      )}

      {/* ═══ ABA: SOLICITAÇÕES ═══ */}
      {aba === 'solicitacoes' && (
        <div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label className="field"><span>Transportadora</span><input value={filtroSol.transportadora} onChange={(e) => setFiltroSol((f) => ({ ...f, transportadora: e.target.value }))} placeholder="Todas" /></label>
            <label className="field"><span>Status</span><select value={filtroSol.status} onChange={(e) => setFiltroSol((f) => ({ ...f, status: e.target.value }))}><option value="">Todos</option>{Object.entries(STATUS_SOL).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</select></label>
            <button className="btn-secondary" type="button" onClick={carregarSolicitacoes} disabled={carregandoSol}>Buscar</button>
            <button className="btn-primary" type="button" onClick={() => setNovaSol({ transportadora: '', canal: '', descricao: '', observacao: '' })}>+ Nova solicitação</button>
          </div>

          {erroSol && <div className="sim-alert error">{erroSol}</div>}

          {novaSol && (
            <div className="panel-card" style={{ marginBottom: 16 }}>
              <strong style={{ display: 'block', marginBottom: 12 }}>Nova solicitação de alteração de prazo</strong>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
                <label className="field"><span>Transportadora *</span><input value={novaSol.transportadora} onChange={(e) => setNovaSol((f) => ({ ...f, transportadora: e.target.value }))} /></label>
                <label className="field"><span>Canal</span><select value={novaSol.canal} onChange={(e) => setNovaSol((f) => ({ ...f, canal: e.target.value }))}><option value="">Ambos</option><option value="B2C">B2C</option><option value="ATACADO">ATACADO</option></select></label>
                <label className="field" style={{ gridColumn: '1 / -1' }}><span>Descrição</span><input value={novaSol.descricao} onChange={(e) => setNovaSol((f) => ({ ...f, descricao: e.target.value }))} placeholder="Resumo da solicitação" /></label>
                <label className="field" style={{ gridColumn: '1 / -1' }}><span>Observação da transportadora</span><textarea rows={2} value={novaSol.observacao} onChange={(e) => setNovaSol((f) => ({ ...f, observacao: e.target.value }))} style={{ width: '100%', padding: 6, border: '1px solid #ddd', borderRadius: 4 }} /></label>
              </div>
              <p style={{ fontSize: 12, color: '#666', margin: '10px 0 0' }}>Após criar, adicione os itens de alteração de prazo na tela de detalhe da solicitação.</p>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button className="btn-primary" type="button" disabled={salvandoSol || !novaSol.transportadora} onClick={async () => {
                  setSalvandoSol(true); setErroSol('');
                  try {
                    const sol = await criarSolicitacao({ ...novaSol, solicitadoPor: 'Sistema' });
                    setNovaSol(null); await carregarSolicitacoes(); await abrirSolicitacao(sol.id);
                  } catch (e) { setErroSol(e.message); } finally { setSalvandoSol(false); }
                }}>{salvandoSol ? 'Criando...' : 'Criar solicitação'}</button>
                <button className="btn-secondary" type="button" onClick={() => setNovaSol(null)}>Cancelar</button>
              </div>
            </div>
          )}

          <section className="table-card">
            <div className="tracking-prazos-table-wrap">
              <table>
                <thead><tr><th>Protocolo</th><th>Transportadora</th><th>Canal</th><th>Status</th><th>Itens</th><th>Solicitado em</th><th>Aprovado em</th><th>Ações</th></tr></thead>
                <tbody>
                  {solicitacoes.map((sol) => (
                    <tr key={sol.id}>
                      <td><strong>{sol.protocolo}</strong></td>
                      <td>{sol.transportadora}</td>
                      <td>{sol.canal || 'Ambos'}</td>
                      <td><Badge tipo="sol" valor={sol.status} /></td>
                      <td>{num(sol.total_itens)}</td>
                      <td>{dataHoraBr(sol.solicitado_em)}</td>
                      <td>{dataBr(sol.aprovado_em)}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn-secondary" type="button" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => abrirSolicitacao(sol.id)}>Detalhe</button>
                          {sol.status === 'APROVADO' && <button className="btn-primary" type="button" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => baixarVerum(sol.id)}>↓ Verum</button>}
                          {sol.status === 'PENDENTE' && <button className="btn-secondary" type="button" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => mudarStatusSol(sol.id, 'EM_ANALISE', '')}>Analisar</button>}
                          {sol.status === 'EM_ANALISE' && (
                            <>
                              <button className="btn-primary" type="button" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => { const obs = window.prompt('Observação (opcional):'); mudarStatusSol(sol.id, 'APROVADO', obs || ''); }}>Aprovar</button>
                              <button className="btn-secondary" type="button" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => { const obs = window.prompt('Motivo da rejeição:'); if (obs !== null) mudarStatusSol(sol.id, 'REJEITADO', obs); }}>Rejeitar</button>
                            </>
                          )}
                          {sol.status === 'APROVADO' && <button className="btn-secondary" type="button" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => mudarStatusSol(sol.id, 'APLICADO', '')}>Marcar aplicado</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!solicitacoes.length && !carregandoSol && <tr><td colSpan={8} className="empty">Nenhuma solicitação encontrada.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          {/* Modal de detalhe da solicitação */}
          {solDetalhe && (
            <div className="sim-overlay" onClick={() => setSolDetalhe(null)} role="presentation">
              <div className="sim-modal" style={{ maxWidth: 820, maxHeight: '80vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                  <div>
                    <div style={{ fontSize: 12, color: '#666' }}>Solicitação de alteração de prazo</div>
                    <h2 style={{ margin: 0, fontSize: 18 }}>{solDetalhe.protocolo} — {solDetalhe.transportadora}</h2>
                    <div style={{ marginTop: 4 }}><Badge tipo="sol" valor={solDetalhe.status} /></div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {solDetalhe.status === 'APROVADO' && <button className="btn-primary" type="button" onClick={() => baixarVerum(solDetalhe.id)}>↓ Gerar arquivo Verum</button>}
                    <button className="btn-secondary" type="button" onClick={() => setSolDetalhe(null)}>Fechar</button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16, fontSize: 13 }}>
                  <div><strong>Solicitado por:</strong> {solDetalhe.solicitado_por || '-'}<br /><strong>Em:</strong> {dataHoraBr(solDetalhe.solicitado_em)}</div>
                  <div><strong>Aprovado por:</strong> {solDetalhe.aprovado_por || '-'}<br /><strong>Em:</strong> {dataHoraBr(solDetalhe.aprovado_em)}</div>
                  {solDetalhe.descricao && <div style={{ gridColumn: '1 / -1' }}><strong>Descrição:</strong> {solDetalhe.descricao}</div>}
                  {solDetalhe.observacao_transportadora && <div style={{ gridColumn: '1 / -1' }}><strong>Observação da transportadora:</strong> {solDetalhe.observacao_transportadora}</div>}
                  {solDetalhe.observacao_interna && <div style={{ gridColumn: '1 / -1' }}><strong>Observação interna:</strong> {solDetalhe.observacao_interna}</div>}
                </div>

                <strong style={{ display: 'block', marginBottom: 8 }}>Itens da solicitação ({num((solDetalhe.itens || []).length)})</strong>
                <div className="tracking-prazos-table-wrap">
                  <table>
                    <thead><tr><th>UF Orig.</th><th>Cidade Origem</th><th>UF Dest.</th><th>Cidade Destino</th><th>Prazo atual</th><th>Prazo proposto</th><th>Variação</th><th>Motivo</th></tr></thead>
                    <tbody>
                      {(solDetalhe.itens || []).map((item) => (
                        <tr key={item.id}>
                          <td>{item.uf_origem || '-'}</td>
                          <td>{item.cidade_origem || '-'}</td>
                          <td>{item.uf_destino || '-'}</td>
                          <td>{item.cidade_destino || '-'}</td>
                          <td>{item.prazo_atual ?? '-'} d</td>
                          <td><strong>{item.prazo_proposto} d</strong></td>
                          <td className={item.prazo_proposto > (item.prazo_atual ?? 0) ? 'delay' : 'success'}>
                            {item.prazo_atual != null ? `${item.prazo_proposto > item.prazo_atual ? '+' : ''}${item.prazo_proposto - item.prazo_atual} d` : '-'}
                          </td>
                          <td>{item.motivo || '-'}</td>
                        </tr>
                      ))}
                      {!(solDetalhe.itens || []).length && <tr><td colSpan={8} className="empty">Sem itens cadastrados.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══ ABA: CALIBRAÇÃO OTD ═══ */}
      {aba === 'calibracao' && <AbaCalibracao />}

      {/* ═══ ABA: CONFIGURAÇÃO ═══ */}
      {aba === 'configuracao' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div>
              <strong>Regras de prazo próprio</strong>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: '#666' }}>Configure os prazos corretos por transportadora e origem para o cálculo de desempenho real.</p>
            </div>
            <button className="btn-primary" type="button" onClick={() => { setNovaRegra(true); setEditandoRegra(null); }}>+ Nova regra</button>
          </div>

          {erroRegras && <div className="sim-alert error">{erroRegras}</div>}

          {novaRegra && <FormRegra onSalvar={salvarRegraHandler} onCancelar={() => setNovaRegra(false)} salvando={salvandoRegra} transportadoras={transportadorasOpcoes} />}

          <section className="table-card">
            <div className="tracking-prazos-table-wrap">
              <table>
                <thead><tr><th>Transportadora</th><th>CD</th><th>UF Orig.</th><th>UF Dest.</th><th>Prazo base</th><th>Expedição</th><th>Adicionais</th><th>Vigência</th><th>Depois almoço</th><th>Status</th><th></th></tr></thead>
                <tbody>
                  {regras.map((r) => (
                    <tr key={r.id}>
                      {editandoRegra === r.id ? (
                        <td colSpan={11}><FormRegra regra={r} onSalvar={salvarRegraHandler} onCancelar={() => setEditandoRegra(null)} salvando={salvandoRegra} transportadoras={transportadorasOpcoes} /></td>
                      ) : (
                        <>
                          <td><strong>{r.transportadora}</strong></td>
                          <td>{r.nome_cd}</td>
                          <td>{r.uf_origem || '—'}</td>
                          <td>{r.uf_destino || '—'}</td>
                          <td>{r.prazo_base_dias} d</td>
                          <td>{r.dias_expedicao} d</td>
                          <td>{r.dias_adicionais ? `+${r.dias_adicionais} d` : '—'}</td>
                          <td style={{ fontSize: 12 }}>{r.vigencia_inicio ? `${dataBr(r.vigencia_inicio)} → ${r.vigencia_fim ? dataBr(r.vigencia_fim) : 'indefinido'}` : 'Sempre'}</td>
                          <td>{r.acrescimo_apos_almoco ? '+1 d' : '—'}</td>
                          <td><span className={`tracking-prazo-badge ${r.ativo ? 'success' : 'neutral'}`}>{r.ativo ? 'Ativa' : 'Inativa'}</span></td>
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button className="btn-secondary" type="button" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => setEditandoRegra(r.id)}>Editar</button>
                              <button className="btn-secondary" type="button" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => excluirRegraHandler(r.id)}>Excluir</button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                  {!regras.length && <tr><td colSpan={11} className="empty">Nenhuma regra configurada. Adicione regras para habilitar a simulação de desempenho.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <div className="panel-card" style={{ marginTop: 16, fontSize: 13 }}>
            <strong>Como funciona o cálculo de desempenho</strong>
            <ul style={{ marginTop: 8, paddingLeft: 20, lineHeight: 1.8 }}>
              <li>A regra mais específica (transportadora + UF origem + UF destino + vigência) tem prioridade sobre regras genéricas.</li>
              <li><strong>Data base:</strong> data de embarque (<code>data_transporte</code>) no tracking.</li>
              <li><strong>Data esperada:</strong> data base + prazo base + dias adicionais (calendar days).</li>
              <li>CT-es sem regra configurada aparecem como &quot;Sem regra&quot; e não entram no cálculo de aderência.</li>
              <li>O <strong>+1 dia depois do almoço</strong> e os dias de expedição são configuráveis mas aplicados manualmente na análise — para aplicação automática, ligue a opção e garanta que o CT-e tenha timestamp de emissão.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
