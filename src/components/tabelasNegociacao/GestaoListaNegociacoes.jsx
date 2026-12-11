import React from 'react';
import {
  filtrarTabelasGestao,
  formatarMoeda,
  formatarData,
  getEstadoSimulacaoNegociacao,
  usuarioEhGestor,
} from '../../utils/tabelasNegociacaoGestao';
import { gestaoStyles } from './GestaoStyles';

export default function GestaoListaNegociacoes({
  tabelas = [],
  filtros = {},
  sessao = null,
  onAbrir,
  onEnviarAprovacao,
  onAlternarSimulacao,
  onDescontinuar,
  onExcluir,
  onDuplicarIbge,
  selecionadaId = null,
}) {
  const podeExcluir = usuarioEhGestor(sessao);
  const lista = filtrarTabelasGestao(tabelas, filtros, sessao);
  // Mesma transportadora+origem+canal com mais de uma tabela: sem rótulo, não
  // dá para saber qual é qual (aqui e no Simulador Realizado).
  const chaveGrupo = (t) => [t.transportadora, t.origem_label, t.canal].map((v) => String(v || '').trim().toUpperCase()).join('|');
  const qtdPorGrupo = new Map();
  lista.forEach((t) => { const k = chaveGrupo(t); qtdPorGrupo.set(k, (qtdPorGrupo.get(k) || 0) + 1); });

  return (
    <section className="sim-card">
      <div className="sim-resultado-topo compact-top">
        <div>
          <h2 style={{ margin: 0 }}>Lista de negociações</h2>
          <p style={{ margin: '4px 0 0', color: '#64748b' }}>{lista.length} registro(s) no recorte atual</p>
        </div>
      </div>

      <div style={gestaoStyles.tabelaWrap}>
        <table className="sim-analise-tabela">
          <thead>
            <tr>
              <th>Negociação</th>
              <th>Transportadora</th>
              <th>Tipo</th>
              <th>Status</th>
              <th>Negociador</th>
              <th>Criado por</th>
              <th>Canal</th>
              <th>Origem</th>
              <th>Saving / Impacto</th>
              <th>Datas</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((t) => {
              const estSim = getEstadoSimulacaoNegociacao(t);
              return (
              <tr key={t.id} style={t.id === selecionadaId ? { background: '#eff6ff' } : undefined}>
                <td>
                  <strong>{t.nome_negociacao}</strong>
                  {t.variante_tabela || t.tabela_alternativa_de ? (
                    <div style={{ marginTop: 4 }}>
                      <span
                        title={t.tabela_alternativa_de ? 'Tabela alternativa (mesma transportadora+origem)' : 'Tabela principal'}
                        style={{ display: 'inline-block', fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: t.tabela_alternativa_de ? '#ede9fe' : '#e0f2fe', color: t.tabela_alternativa_de ? '#5b21b6' : '#0369a1' }}
                      >
                        {t.tabela_alternativa_de ? 'Alternativa' : 'Principal'}{t.variante_tabela ? `: ${t.variante_tabela}` : ''}
                      </span>
                    </div>
                  ) : (qtdPorGrupo.get(chaveGrupo(t)) || 0) > 1 ? (
                    <div style={{ marginTop: 4 }}>
                      <span
                        title='Há mais de uma tabela desta transportadora nesta origem. Clique em "Abrir" e preencha "Identificação da tabela" (ex.: Agrícola / Normal) para diferenciá-las aqui e no Simulador Realizado.'
                        style={{ display: 'inline-block', fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#fef3c7', color: '#92400e' }}
                      >
                        {qtdPorGrupo.get(chaveGrupo(t))} tabelas nesta origem · sem rótulo
                      </span>
                    </div>
                  ) : null}
                </td>
                <td>{t.transportadora}</td>
                <td>{t.is_reajuste ? 'Reajuste' : t.tipo_negociacao_norm === 'TABELA_LOTACAO' ? 'Lotação' : 'Nova'}</td>
                <td>
                  <span style={gestaoStyles.badgeStatus(t.status_gestao_cor)}>{t.status_gestao_label}</span>
                </td>
                <td>{t.negociador_display}</td>
                <td>{t.criado_por_display}</td>
                <td>
                  {(t.analises_canais || []).length > 1 ? (t.analises_canais || []).map((analise) => (
                    <div key={analise.canal} style={{ fontSize: 11, marginBottom: 3 }}>
                      <strong>{analise.label}</strong> · analisado
                    </div>
                  )) : t.canal}
                </td>
                <td>{t.origem_label}</td>
                <td>
                  <div style={{ fontSize: 12 }}>
                    {(t.analises_canais || []).length > 1 ? (
                      <>
                        {(t.analises_canais || []).map((analise) => (
                          <div key={analise.canal}>{analise.label}: {formatarMoeda(analise.saving)}</div>
                        ))}
                        <div style={{ marginTop: 3 }}><strong>Total: {formatarMoeda(t.saving_estimado)}</strong></div>
                      </>
                    ) : <div>Saving: {formatarMoeda(t.saving_estimado)}</div>}
                    {t.is_reajuste ? <div>Impacto: {formatarMoeda(t.impacto_reajuste)}</div> : null}
                  </div>
                </td>
                <td style={{ fontSize: 11 }}>
                  <div>Criada: {formatarData(t.criado_em)}</div>
                  <div>Atualizada: {formatarData(t.atualizado_em || t.criado_em)}</div>
                  {t.sem_atualizacao_alerta ? <div style={{ color: '#dc2626' }}>Sem atualização há {t.dias_sem_atualizacao}d</div> : null}
                </td>
                <td>
                  <div style={gestaoStyles.linhaAcao}>
                    <button className="primary" type="button" onClick={() => onAbrir(t)}>Abrir</button>
                    {typeof onAlternarSimulacao === 'function' ? (
                      <button className="sim-tab" type="button" onClick={() => onAlternarSimulacao(t)}>
                        {estSim.rotuloAcao}
                      </button>
                    ) : null}
                    {['EM_NEGOCIACAO', 'EM_ANALISE', 'DEVOLVIDA_AJUSTE', 'APROVADA_NEGOCIADOR'].includes(t.status_gestao) ? (
                      <button className="sim-tab" type="button" onClick={() => onEnviarAprovacao(t)}>Enviar p/ aprovação</button>
                    ) : null}
                    {typeof onDescontinuar === 'function'
                      && !['CANCELADA', 'SUBSTITUIDA'].includes(t.status_gestao)
                      && (podeExcluir || t.minha_negociacao) ? (
                        <button
                          className="sim-tab"
                          type="button"
                          onClick={() => onDescontinuar(t)}
                          style={{ color: '#b45309', borderColor: '#fed7aa' }}
                        >
                          Descontinuar
                        </button>
                      ) : null}
                    {typeof onDuplicarIbge === 'function' ? (
                      <button
                        className="sim-tab"
                        type="button"
                        title="Cria uma cópia desta negociação com ibge_origem preenchido em todos os itens"
                        onClick={() => onDuplicarIbge(t)}
                        style={{ color: '#0369a1', borderColor: '#bae6fd' }}
                      >Duplicar (IBGE)</button>
                    ) : null}
                    {podeExcluir && typeof onExcluir === 'function' ? (
                      <button
                        type="button"
                        title="Excluir negociação inteira (gestor)"
                        onClick={() => onExcluir(t)}
                        style={{ background: 'none', border: '1px solid #fecaca', color: '#dc2626', borderRadius: 6, padding: '2px 8px', cursor: 'pointer' }}
                      >Excluir</button>
                    ) : null}
                    <span style={{ fontSize: 11, color: estSim.statusCor, width: '100%' }}>{estSim.rotuloStatus}</span>
                  </div>
                </td>
              </tr>
            );
            })}
            {!lista.length ? <tr><td colSpan="11">Nenhuma negociação encontrada com os filtros atuais.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
