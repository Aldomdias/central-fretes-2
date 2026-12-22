import React, { useCallback, useEffect, useState } from 'react';
import {
  REGIMES, TIPOS_PRECIFICACAO, aliquotaNaData, fatorReducao, getDataSimulacao, resolverConfigReforma,
} from '../../utils/reformaTributaria.js';
import {
  carregarContextoReforma, efetivarReforma, listarTabelasDaTransportadora, prepararPropagacao,
  propagarParaTabelas, salvarConfigTabela, salvarConfigTransportadora, voltarAHerdar,
} from '../../services/reformaTributariaService.js';

const rotuloTabela = (t) => `${t.cidade} · ${t.canal}${t.grupo ? ` · ${t.grupo}` : ''}`;
const paraCampo = (v) => (v === null || v === undefined ? '' : String(v));

// CBS e IBS nas generalidades: somente consulta (editados em Ferramentas > Reforma Tributaria).
export function GeneralidadeCbsIbs() {
  const [contexto, setContexto] = useState(null);
  useEffect(() => { carregarContextoReforma().then(setContexto); }, []);
  if (!contexto?.ativo) return null;
  const hoje = getDataSimulacao();
  const data = hoje > contexto.dataInicio ? hoje : contexto.dataInicio;
  const aliq = aliquotaNaData(contexto, data);
  const fmt = (v) => v.toLocaleString('pt-BR');
  return (
    <p style={{ fontSize: 13, color: '#475569' }} title="Valores da tabela de alíquotas vigente (Ferramentas > Reforma Tributária).">
      <strong>CBS: {fmt(aliq.cbs)}%</strong> · <strong>IBS: {fmt(aliq.ibs)}%</strong>
      {' '}— por fora, vigentes em {data.split('-').reverse().join('/')} (somente consulta)
    </p>
  );
}

// Bloco "Reforma tributaria" do cadastro da transportadora, com as tabelas dela.
export default function ReformaTransportadoraSection({ transportadora, podeEditar, usuario }) {
  const [aberto, setAberto] = useState(false);
  const [contexto, setContexto] = useState(null);
  const [tabelas, setTabelas] = useState([]);
  const [form, setForm] = useState({ regime: '', pisCofins: '', desconto: '', aplicarReducao: true });
  const [propagacao, setPropagacao] = useState(null);
  const [marcadas, setMarcadas] = useState([]);
  const [vigencia, setVigencia] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const recarregar = useCallback(async () => {
    const ctx = await carregarContextoReforma({ forcar: true });
    setContexto(ctx);
    if (!ctx) return;
    setVigencia((v) => v || ctx.dataInicio);
    const atual = ctx.porId[String(transportadora.id)];
    setForm({
      regime: atual?.regime || '',
      pisCofins: paraCampo(atual?.pisCofins),
      desconto: paraCampo(atual?.desconto),
      aplicarReducao: atual?.aplicarReducao ?? true,
    });
    setTabelas(await listarTabelasDaTransportadora(transportadora.id));
  }, [transportadora.id]);

  useEffect(() => { if (aberto) recarregar().catch((e) => setMensagem(e.message)); }, [aberto, recarregar]);

  const executar = async (acao, sucesso) => {
    setOcupado(true); setMensagem('');
    try {
      await acao();
      await recarregar();
      if (sucesso) setMensagem(sucesso);
    } catch (e) {
      setMensagem(e.message || String(e));
    } finally {
      setOcupado(false);
    }
  };

  const escolherRegime = (regime) => {
    const padrao = contexto?.regimes?.[regime];
    setForm((f) => ({ ...f, regime, pisCofins: paraCampo(padrao?.pisCofins), desconto: paraCampo(padrao?.desconto) }));
  };

  const salvar = () => executar(async () => {
    await salvarConfigTransportadora(transportadora, form, usuario);
    const plano = await prepararPropagacao(transportadora.id);
    if (window.confirm(`Aplicar a todas as tabelas desta transportadora?\n\n${plano.herdando.length} herdando, ${plano.ajustadas.length} com ajuste manual, ${plano.posReforma.length} pós-reforma (nunca afetadas).`)) {
      if (plano.ajustadas.length) { setPropagacao(plano); setMarcadas([]); } else await propagarParaTabelas(transportadora, plano, [], usuario);
    }
  }, 'Configuração salva.');

  const concluirPropagacao = () => executar(async () => {
    await propagarParaTabelas(transportadora, propagacao, marcadas, usuario);
    setPropagacao(null);
  }, 'Propagação aplicada.');

  const configEfetiva = (t) => resolverConfigReforma(contexto, {
    transportadora: { id: transportadora.id, nome: transportadora.nome, varianteTabela: t.grupo || null },
    origem: { id: t.origemId },
  });

  const efetivaveis = tabelas.filter((t) => !t.efetivadaDesde && t.tipoPrecificacao === 'PRE' && configEfetiva(t).aplicarReducao);

  const efetivar = (lista) => {
    const fatores = lista.map((t) => { const c = configEfetiva(t); return `${rotuloTabela(t)}: × ${fatorReducao(c.pisCofins, c.desconto).toFixed(6)}`; });
    if (!window.confirm(`Efetivar a reforma em ${lista.length} tabela(s), valendo a partir de ${vigencia.split('-').reverse().join('/')}?\n\nÉ criada uma NOVA VERSÃO com os valores × fator; a original fica arquivada e continua valendo para CT-es anteriores.\n\n${fatores.slice(0, 15).join('\n')}${fatores.length > 15 ? '\n…' : ''}`)) return;
    executar(async () => {
      for (const tabela of lista) {
        // eslint-disable-next-line no-await-in-loop
        await efetivarReforma({ transportadora, tabela, vigencia, usuario });
      }
    }, `${lista.length} tabela(s) efetivada(s). Recarregue as tabelas (Ctrl+F5) antes de simular.`);
  };

  return (
    <section className="sim-card" style={{ marginTop: 12 }}>
      <button type="button" className="btn-secondary" onClick={() => setAberto((v) => !v)}>
        {aberto ? '▾' : '▸'} Reforma tributária
      </button>
      {aberto && !contexto && <p>Reforma tributária indisponível: a migration 20261219_001_reforma_tributaria.sql ainda não foi aplicada.</p>}
      {aberto && contexto && (
        <>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end', marginTop: 10 }}>
            <label className="field">Regime tributário
              <select value={form.regime} disabled={!podeEditar} onChange={(e) => escolherRegime(e.target.value)}>
                <option value="">Não informado</option>
                {Object.entries(REGIMES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
            <label className="field">% PIS/Cofins<input type="number" step="0.01" value={form.pisCofins} disabled={!podeEditar} onChange={(e) => setForm({ ...form, pisCofins: e.target.value })} /></label>
            <label className="field">% desconto comercial<input type="number" step="0.01" value={form.desconto} disabled={!podeEditar} onChange={(e) => setForm({ ...form, desconto: e.target.value })} /></label>
            <label><input type="checkbox" checked={form.aplicarReducao} disabled={!podeEditar} onChange={(e) => setForm({ ...form, aplicarReducao: e.target.checked })} /> Aplicar redução PIS/Cofins</label>
            <button type="button" className="btn-primary" disabled={!podeEditar || ocupado || !form.regime} onClick={salvar}>Salvar</button>
          </div>
          {!form.regime && <p style={{ color: '#b45309' }}>Sem regime não há redução; a partir da data de início o CBS/IBS é calculado mesmo assim.</p>}
          <GeneralidadeCbsIbs />

          {propagacao && (
            <div style={{ border: '1px solid #fcd34d', borderRadius: 8, padding: 10, margin: '8px 0' }}>
              <strong>Tabelas com ajuste manual — marque as que quer sobrescrever:</strong>
              {propagacao.ajustadas.map((t) => (
                <label key={t.chave} style={{ display: 'block' }}>
                  <input type="checkbox" checked={marcadas.includes(t.chave)} onChange={(e) => setMarcadas((m) => (e.target.checked ? [...m, t.chave] : m.filter((c) => c !== t.chave)))} /> {rotuloTabela(t)}
                </label>
              ))}
              <button type="button" className="btn-primary" disabled={ocupado} onClick={concluirPropagacao}>Aplicar</button>{' '}
              <button type="button" className="btn-secondary" onClick={() => setPropagacao(null)}>Cancelar</button>
            </div>
          )}

          <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', marginTop: 10 }}>
            <label className="field">Nova versão vale a partir de<input type="date" value={vigencia} onChange={(e) => setVigencia(e.target.value)} /></label>
            <button type="button" className="btn-secondary" disabled={!podeEditar || ocupado || !efetivaveis.length} onClick={() => efetivar(efetivaveis)}>Efetivar reforma em todas ({efetivaveis.length})</button>
          </div>

          <div style={{ overflow: 'auto', maxHeight: 420 }}>
            <table className="sim-analise-tabela">
              <thead><tr><th>Tabela</th><th>Tipo de precificação</th><th>Redução</th><th>% PIS/Cofins</th><th>% desconto</th><th>Origem</th><th /></tr></thead>
              <tbody>
                {tabelas.map((t) => {
                  const cfg = configEfetiva(t);
                  const ajustada = cfg.origemConfig === 'tabela';
                  const gravar = (patch) => executar(() => salvarConfigTabela({ ...t, nome: `${transportadora.nome} ${rotuloTabela(t)}` }, patch, usuario));
                  return (
                    <tr key={`${t.chave}|${cfg.aplicarReducao}|${cfg.pisCofins}|${cfg.desconto}`}>
                      <td>{rotuloTabela(t)}{t.efetivadaDesde && <small> (original arquivada; nova versão desde {t.efetivadaDesde.split('-').reverse().join('/')})</small>}</td>
                      <td>
                        <select value={t.tipoPrecificacao} disabled={!podeEditar || ocupado || Boolean(t.efetivadaDesde)} onChange={(e) => gravar({ tipoPrecificacao: e.target.value })}>
                          {Object.entries(TIPOS_PRECIFICACAO).map(([v, rotulo]) => <option key={v} value={v}>{rotulo}</option>)}
                        </select>
                      </td>
                      <td><input type="checkbox" checked={cfg.aplicarReducao} disabled={!podeEditar || ocupado || !cfg.regime} onChange={(e) => gravar({ aplicarReducao: e.target.checked })} /></td>
                      <td><input type="number" step="0.01" style={{ width: 80 }} defaultValue={cfg.pisCofins} disabled={!podeEditar || ocupado} onBlur={(e) => Number(e.target.value) !== cfg.pisCofins && gravar({ pisCofins: e.target.value })} /></td>
                      <td><input type="number" step="0.01" style={{ width: 80 }} defaultValue={cfg.desconto} disabled={!podeEditar || ocupado} onBlur={(e) => Number(e.target.value) !== cfg.desconto && gravar({ desconto: e.target.value })} /></td>
                      <td>{ajustada ? 'ajustado nesta tabela' : 'herdado da transportadora'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {ajustada && <button type="button" className="btn-secondary" disabled={!podeEditar || ocupado} onClick={() => executar(() => voltarAHerdar(t, usuario))}>Voltar a herdar</button>}{' '}
                        {efetivaveis.includes(t) && <button type="button" className="btn-secondary" disabled={!podeEditar || ocupado} onClick={() => efetivar([t])}>Efetivar reforma</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {mensagem && <p>{mensagem}</p>}
    </section>
  );
}
