import React, { useCallback, useEffect, useState } from 'react';
import { REGIMES } from '../../utils/reformaTributaria.js';
import {
  carregarDadosReforma, excluirAliquotaReforma, listarLogReforma, listarTransportadorasReforma, prepararPropagacao,
  propagarParaTabelas, salvarAliquotaReforma, salvarConfigTransportadora, salvarGlobalReforma,
} from '../../services/reformaTributariaService.js';

const data = (v) => (v ? v.split('-').reverse().join('/') : '—');

// Ferramentas > Reforma Tributaria: parametrizacao global, aliquotas, acao em massa e historico.
export default function ReformaConfigPainel({ usuario }) {
  const [dados, setDados] = useState(null);
  const [transportadoras, setTransportadoras] = useState([]);
  const [log, setLog] = useState([]);
  const [global, setGlobal] = useState(null);
  const [nova, setNova] = useState({ inicio: '', fim: '', cbs: '', ibs: '' });
  const [busca, setBusca] = useState('');
  const [selecionadas, setSelecionadas] = useState([]);
  const [massa, setMassa] = useState({ regime: 'REAL', aplicarReducao: true, desconto: '' });
  const [mensagem, setMensagem] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const recarregar = useCallback(async () => {
    const [d, t, l] = await Promise.all([carregarDadosReforma(), listarTransportadorasReforma(), listarLogReforma()]);
    setDados(d); setGlobal(d.global); setTransportadoras(t); setLog(l);
  }, []);

  useEffect(() => { recarregar().catch((e) => setMensagem(`Não foi possível carregar (a migration 20261219_001 foi aplicada?): ${e.message}`)); }, [recarregar]);

  const executar = async (acao, sucesso) => {
    setOcupado(true); setMensagem('');
    try {
      await acao();
      await recarregar();
      setMensagem(sucesso);
    } catch (e) {
      setMensagem(e.message || String(e));
    } finally {
      setOcupado(false);
    }
  };

  if (!dados || !global) return <p>{mensagem || 'Carregando…'}</p>;

  const porId = new Map(dados.transportadoras.map((t) => [String(t.transportadoraId), t]));
  const visiveis = transportadoras.filter((t) => t.nome.toLowerCase().includes(busca.toLowerCase()));

  const alterarRegime = (regime, campo, valor) => setGlobal({
    ...global, regimes: { ...global.regimes, [regime]: { ...global.regimes[regime], [campo]: valor === '' ? 0 : Number(valor) } },
  });

  const aplicarMassa = () => {
    const alvos = transportadoras.filter((t) => selecionadas.includes(t.id));
    if (!window.confirm(`Aplicar ${REGIMES[massa.regime]} em ${alvos.length} transportadora(s)?`)) return;
    const todasTabelas = window.confirm('Aplicar a todas as tabelas dessas transportadoras?\n\nOK = propaga para as pré-reforma que herdam (ajustadas manualmente são mantidas e listadas). Cancelar = salva só como padrão. Pós-reforma nunca são afetadas.');
    const ajustadas = [];
    executar(async () => {
      for (const t of alvos) {
        const padrao = global.regimes[massa.regime];
        // eslint-disable-next-line no-await-in-loop
        await salvarConfigTransportadora(t, {
          regime: massa.regime, pisCofins: padrao.pisCofins, desconto: massa.desconto === '' ? padrao.desconto : massa.desconto, aplicarReducao: massa.aplicarReducao,
        }, usuario, 'massa');
        if (todasTabelas) {
          // eslint-disable-next-line no-await-in-loop
          const plano = await prepararPropagacao(t.id);
          // eslint-disable-next-line no-await-in-loop
          await propagarParaTabelas(t, plano, [], usuario, 'massa');
          plano.ajustadas.forEach((tab) => ajustadas.push(`${t.nome} · ${tab.cidade} · ${tab.canal}`));
        }
      }
      setSelecionadas([]);
      if (ajustadas.length) window.alert(`Mantidas com ajuste manual (para sobrescrever, abra a transportadora):\n\n${ajustadas.slice(0, 30).join('\n')}${ajustadas.length > 30 ? '\n…' : ''}`);
    }, `${alvos.length} transportadora(s) atualizada(s).`);
  };

  return (
    <div>
      {mensagem && <p><strong>{mensagem}</strong></p>}

      <h3>Regra global</h3>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
        <label><input type="checkbox" checked={global.ativa} onChange={(e) => setGlobal({ ...global, ativa: e.target.checked })} /> <strong>Regra ligada</strong> (desmarcada = stand-by, nada muda nos cálculos)</label>
        <label className="field">Início da regra<input type="date" value={global.dataInicio} onChange={(e) => setGlobal({ ...global, dataInicio: e.target.value })} /></label>
        <label><input type="checkbox" checked={global.auditoriaUsaBrutoReforma} onChange={(e) => setGlobal({ ...global, auditoriaUsaBrutoReforma: e.target.checked })} /> Auditoria decide pela tarifa depois da reforma</label>
      </div>
      <p style={{ fontSize: 13 }}>
        Situação salva: <strong>{dados.global.ativa ? `ligada, vale a partir de ${data(dados.global.dataInicio)}` : 'em stand-by'}</strong>
      </p>
      <table className="sim-analise-tabela" style={{ maxWidth: 520 }}>
        <thead><tr><th>Regime</th><th>% PIS/Cofins</th><th>% desconto comercial</th></tr></thead>
        <tbody>
          {Object.entries(REGIMES).map(([regime, rotulo]) => (
            <tr key={regime}>
              <td>{rotulo}</td>
              <td><input type="number" step="0.01" value={global.regimes[regime].pisCofins} onChange={(e) => alterarRegime(regime, 'pisCofins', e.target.value)} /></td>
              <td><input type="number" step="0.01" value={global.regimes[regime].desconto} onChange={(e) => alterarRegime(regime, 'desconto', e.target.value)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="btn-primary" disabled={ocupado || !global.dataInicio} onClick={() => executar(() => salvarGlobalReforma(global, usuario), 'Regra global salva.')}>Salvar regra global</button>

      <h3>Alíquotas CBS/IBS por vigência</h3>
      <table className="sim-analise-tabela" style={{ maxWidth: 640 }}>
        <thead><tr><th>Início</th><th>Fim</th><th>% CBS</th><th>% IBS</th><th /></tr></thead>
        <tbody>
          {dados.aliquotas.map((a) => (
            <tr key={a.id}>
              <td>{data(a.inicio)}</td><td>{data(a.fim)}</td><td>{a.cbs.toLocaleString('pt-BR')}</td><td>{a.ibs.toLocaleString('pt-BR')}</td>
              <td>
                <button type="button" className="btn-secondary" onClick={() => setNova({ ...a })}>Editar</button>{' '}
                <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => window.confirm(`Excluir a alíquota de ${data(a.inicio)}?`) && executar(() => excluirAliquotaReforma(a, usuario), 'Alíquota excluída.')}>Excluir</button>
              </td>
            </tr>
          ))}
          <tr>
            <td><input type="date" value={nova.inicio} onChange={(e) => setNova({ ...nova, inicio: e.target.value })} /></td>
            <td><input type="date" value={nova.fim} onChange={(e) => setNova({ ...nova, fim: e.target.value })} /></td>
            <td><input type="number" step="0.01" value={nova.cbs} onChange={(e) => setNova({ ...nova, cbs: e.target.value })} /></td>
            <td><input type="number" step="0.01" value={nova.ibs} onChange={(e) => setNova({ ...nova, ibs: e.target.value })} /></td>
            <td><button type="button" className="btn-primary" disabled={ocupado || !nova.inicio} onClick={() => executar(async () => { await salvarAliquotaReforma(nova, usuario); setNova({ inicio: '', fim: '', cbs: '', ibs: '' }); }, 'Alíquota salva.')}>{nova.id ? 'Salvar' : 'Incluir'}</button></td>
          </tr>
        </tbody>
      </table>

      <h3>Ação em massa (carga inicial)</h3>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
        <label className="field">Buscar<input value={busca} onChange={(e) => setBusca(e.target.value)} /></label>
        <label className="field">Regime
          <select value={massa.regime} onChange={(e) => setMassa({ ...massa, regime: e.target.value })}>
            {Object.entries(REGIMES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
        <label className="field">% desconto (vazio = do regime)<input type="number" step="0.01" value={massa.desconto} onChange={(e) => setMassa({ ...massa, desconto: e.target.value })} /></label>
        <label><input type="checkbox" checked={massa.aplicarReducao} onChange={(e) => setMassa({ ...massa, aplicarReducao: e.target.checked })} /> Aplicar redução</label>
        <button type="button" className="btn-primary" disabled={ocupado || !selecionadas.length} onClick={aplicarMassa}>Aplicar em {selecionadas.length}</button>
      </div>
      <div style={{ maxHeight: 320, overflow: 'auto' }}>
        <table className="sim-analise-tabela">
          <thead><tr>
            <th><input type="checkbox" checked={visiveis.length > 0 && visiveis.every((t) => selecionadas.includes(t.id))} onChange={(e) => setSelecionadas(e.target.checked ? visiveis.map((t) => t.id) : [])} /></th>
            <th>Transportadora</th><th>Regime</th><th>% PIS/Cofins</th><th>% desconto</th><th>Redução</th>
          </tr></thead>
          <tbody>
            {visiveis.map((t) => {
              const c = porId.get(String(t.id));
              return (
                <tr key={t.id}>
                  <td><input type="checkbox" checked={selecionadas.includes(t.id)} onChange={(e) => setSelecionadas((s) => (e.target.checked ? [...s, t.id] : s.filter((id) => id !== t.id)))} /></td>
                  <td>{t.nome}</td><td>{REGIMES[c?.regime] || '—'}</td><td>{c?.pisCofins ?? '—'}</td><td>{c?.desconto ?? '—'}</td><td>{c?.regime ? (c.aplicarReducao === false ? 'Desligada' : 'Ligada') : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3>Histórico (últimas 200 alterações)</h3>
      <div style={{ maxHeight: 320, overflow: 'auto' }}>
        <table className="sim-analise-tabela">
          <thead><tr><th>Data</th><th>Usuário</th><th>Entidade</th><th>Campo</th><th>Antes</th><th>Depois</th><th>Origem</th></tr></thead>
          <tbody>
            {log.map((l) => (
              <tr key={l.id}>
                <td>{new Date(l.created_at).toLocaleString('pt-BR')}</td><td>{l.usuario}</td><td>{l.entidade}{l.entidade_nome ? ` · ${l.entidade_nome}` : ''}</td><td>{l.campo}</td><td>{l.valor_anterior}</td><td>{l.valor_novo}</td><td>{l.origem}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
