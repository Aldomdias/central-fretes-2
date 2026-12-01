import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  avaliarResposta,
  CATEGORIAS_PERGUNTA,
  criarPergunta,
  encerrarPergunta,
  listarPerguntas,
  processarAgora,
  reenviarParaIa,
  replicarPergunta,
  responderComoEquipe,
  STATUS_PERGUNTA,
  ultimaRodadaIa,
} from '../services/iaPerguntasService';

const dataHora = (v) => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-');

function proximaPassagem() {
  const d = new Date();
  d.setMinutes(5, 0, 0);
  if (d.getTime() <= Date.now()) d.setHours(d.getHours() + 1);
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

const estilos = {
  selo: (cor) => ({ display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: '#fff', background: cor }),
  bolha: (autor) => ({
    padding: '10px 12px',
    borderRadius: 10,
    whiteSpace: 'pre-wrap',
    lineHeight: 1.45,
    fontSize: 13,
    border: '1px solid var(--border)',
    background: autor === 'usuario' ? 'var(--panel-soft)' : 'var(--panel)',
    borderLeft: autor === 'ia' ? '4px solid var(--brand)' : autor === 'humano' ? '4px solid #2f855a' : '1px solid var(--border)',
  }),
  meta: { fontSize: 11, color: 'var(--muted)', marginBottom: 4 },
  linha: (ativa) => ({ cursor: 'pointer', background: ativa ? 'var(--panel-soft)' : undefined }),
};

function Selo({ status }) {
  const s = STATUS_PERGUNTA[status] || { label: status, cor: '#718096' };
  return <span style={estilos.selo(s.cor)}>{s.label}</span>;
}

function NovaPergunta({ sessao, onCriada }) {
  const [categoria, setCategoria] = useState('FATURA');
  const [referencia, setReferencia] = useState('');
  const [texto, setTexto] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const dica = CATEGORIAS_PERGUNTA.find((c) => c.chave === categoria)?.dicaReferencia || '';

  const enviar = async (e) => {
    e.preventDefault();
    setSalvando(true);
    setErro('');
    try {
      const nova = await criarPergunta({ sessao, categoria, referencia, pergunta: texto });
      setTexto('');
      setReferencia('');
      onCriada(nova);
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form className="panel-card" onSubmit={enviar} style={{ display: 'grid', gap: 10 }}>
      <div className="panel-title">Nova pergunta</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(160px, 220px) minmax(180px, 1fr)', gap: 10 }}>
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          Assunto
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            {CATEGORIAS_PERGUNTA.map((c) => <option key={c.chave} value={c.chave}>{c.label}</option>)}
          </select>
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          Referência
          <input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder={dica} />
        </label>
      </div>
      <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
        Pergunta
        <textarea
          rows={4}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Ex.: Por que o robô não auditou a fatura 123456 da FL Brasil? / Por que o AMD deste CT-e deu zero?"
        />
      </label>
      {erro && <div style={{ color: '#c53030', fontSize: 13 }}>{erro}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>
          A IA passa de hora em hora (próxima por volta de {proximaPassagem()}), consulta os dados e responde aqui.
        </span>
        <button type="submit" className="btn-primary" disabled={salvando || texto.trim().length < 10}>
          {salvando ? 'Enviando...' : 'Enviar pergunta'}
        </button>
      </div>
    </form>
  );
}

function DetalhePergunta({ pergunta, sessao, equipe, onAtualizada }) {
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const dono = String(pergunta.usuario_id || '') === String(sessao?.id || '');
  const mensagens = pergunta.mensagens?.length ? pergunta.mensagens : [{ autor: 'usuario', nome: pergunta.usuario_nome, texto: pergunta.pergunta, em: pergunta.criado_em }];
  const av = pergunta.avaliacao || {};

  const executar = async (acao) => {
    setOcupado(true);
    setErro('');
    try {
      const atual = await acao();
      setTexto('');
      onAtualizada(atual);
    } catch (err) {
      setErro(err.message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="panel-card" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="panel-title" style={{ margin: 0 }}>
          #{pergunta.numero} · {CATEGORIAS_PERGUNTA.find((c) => c.chave === pergunta.categoria)?.label || pergunta.categoria}
          {pergunta.referencia ? ` · ${pergunta.referencia}` : ''}
        </div>
        <Selo status={pergunta.status} />
      </div>

      <div style={{ display: 'grid', gap: 8 }}>
        {mensagens.map((m, i) => (
          // eslint-disable-next-line react/no-array-index-key
          <div key={i}>
            <div style={estilos.meta}>
              {m.autor === 'ia' ? 'IA' : m.autor === 'humano' ? `Equipe · ${m.nome || ''}` : (m.nome || 'Usuário')} · {dataHora(m.em)}
            </div>
            <div style={estilos.bolha(m.autor)}>{m.texto}</div>
          </div>
        ))}
        {['PENDENTE', 'EM_ANALISE'].includes(pergunta.status) && (
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Na fila da IA — próxima passagem por volta de {proximaPassagem()}.</div>
        )}
        {pergunta.status === 'ERRO' && <div style={{ fontSize: 12, color: '#c53030' }}>A IA não conseguiu responder: {pergunta.erro}</div>}
      </div>

      {equipe && pergunta.avaliacao && (
        <div style={{ fontSize: 12, border: '1px dashed var(--border)', borderRadius: 8, padding: 10, display: 'grid', gap: 4 }}>
          <strong>Avaliação da IA</strong>
          <span>Tipo: {av.tipo || '-'} · Prioridade: {av.prioridade || '-'} · Precisa da equipe: {av.precisa_humano ? 'sim' : 'não'}</span>
          {av.resumo && <span>Resumo: {av.resumo}</span>}
          {av.acao_sugerida && <span>Ação sugerida: {av.acao_sugerida}</span>}
          {Array.isArray(pergunta.consultas) && pergunta.consultas.length > 0 && (
            <details>
              <summary>{pergunta.consultas.length} consulta(s) feitas · {pergunta.tokens || 0} tokens · {pergunta.modelo || ''}</summary>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {pergunta.consultas.map((c, i) => (
                  // eslint-disable-next-line react/no-array-index-key
                  <li key={i}><code>{c.ferramenta}</code> {JSON.stringify(c.args)}{c.erro ? ` — erro: ${c.erro}` : ''}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {pergunta.respondido_em && dono && pergunta.util == null && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
          A resposta ajudou?
          <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => avaliarResposta({ pergunta, util: true }))}>Sim</button>
          <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => avaliarResposta({ pergunta, util: false }))}>Não</button>
        </div>
      )}
      {pergunta.util != null && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Avaliação do usuário: {pergunta.util ? 'ajudou' : 'não ajudou'}</div>}

      {(dono || equipe) && pergunta.status !== 'ENCERRADA' && (
        <div style={{ display: 'grid', gap: 8 }}>
          <textarea rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={equipe && !dono ? 'Resposta da equipe...' : 'Complementar ou replicar (volta para a fila da IA)...'} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {dono && (
              <button type="button" className="btn-primary" disabled={ocupado || !texto.trim()} onClick={() => executar(() => replicarPergunta({ pergunta, sessao, texto }))}>
                Enviar para a IA
              </button>
            )}
            {equipe && (
              <button type="button" className="btn-primary" disabled={ocupado || !texto.trim()} onClick={() => executar(() => responderComoEquipe({ pergunta, sessao, texto }))}>
                Responder como equipe e encerrar
              </button>
            )}
            {equipe && ['ERRO', 'AGUARDANDO_HUMANO', 'RESPONDIDA'].includes(pergunta.status) && (
              <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => reenviarParaIa({ pergunta }))}>Reenviar para a IA</button>
            )}
            <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => encerrarPergunta({ pergunta }))}>Encerrar</button>
          </div>
        </div>
      )}
      {erro && <div style={{ color: '#c53030', fontSize: 13 }}>{erro}</div>}
    </div>
  );
}

export default function PerguntasIaPage({ sessao }) {
  const equipe = sessao?.perfil === 'GESTAO';
  const [todas, setTodas] = useState(equipe);
  const [filtroStatus, setFiltroStatus] = useState('');
  const [perguntas, setPerguntas] = useState([]);
  const [selecionadaId, setSelecionadaId] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [rodada, setRodada] = useState(null);
  const [processando, setProcessando] = useState(false);
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const [lista, ultima] = await Promise.all([listarPerguntas({ sessao, todas: equipe && todas }), ultimaRodadaIa()]);
      setPerguntas(lista);
      setRodada(ultima);
      setErro('');
    } catch (err) {
      setErro(err.message);
    } finally {
      setCarregando(false);
    }
  }, [sessao, equipe, todas]);

  useEffect(() => {
    carregar();
    const timer = window.setInterval(carregar, 60000);
    return () => window.clearInterval(timer);
  }, [carregar]);

  const filtradas = useMemo(() => perguntas.filter((p) => !filtroStatus || p.status === filtroStatus), [perguntas, filtroStatus]);
  const contagem = useMemo(() => perguntas.reduce((acc, p) => ({ ...acc, [p.status]: (acc[p.status] || 0) + 1 }), {}), [perguntas]);
  const selecionada = perguntas.find((p) => p.id === selecionadaId) || null;

  const atualizarLocal = (p) => {
    setPerguntas((lista) => (lista.some((x) => x.id === p.id) ? lista.map((x) => (x.id === p.id ? p : x)) : [p, ...lista]));
    setSelecionadaId(p.id);
  };

  const rodarAgora = async () => {
    setProcessando(true);
    setAviso('');
    try {
      const r = await processarAgora();
      setAviso(`IA processou: ${r.respondidas} respondida(s), ${r.erros} erro(s) de ${r.pendentes} na fila.`);
      await carregar();
    } catch (err) {
      setAviso(`Falha ao acionar a IA: ${err.message}`);
    } finally {
      setProcessando(false);
    }
  };

  return (
    <div className="page-shell">
      <div className="page-top">
        <div className="page-header">
          <h1>Perguntas para a IA</h1>
          <p>
            Registre dúvidas sobre faturas, auditoria, CT-es, tabelas e AMD. A IA consulta a base (somente leitura) de hora em hora,
            responde e avalia cada solicitação; quando depender de alguém da equipe, ela sinaliza.
          </p>
        </div>
        <div style={{ display: 'grid', gap: 6, justifyItems: 'end', fontSize: 12, color: 'var(--muted)' }}>
          <span>Última passagem da IA: {rodada ? `${dataHora(rodada.iniciado_em)} (${rodada.respondidas || 0} respondidas)` : '-'}</span>
          {equipe && (
            <button type="button" className="btn-secondary" disabled={processando} onClick={rodarAgora}>
              {processando ? 'IA processando...' : 'Processar fila agora'}
            </button>
          )}
        </div>
      </div>
      {aviso && <div className="panel-card" style={{ fontSize: 13 }}>{aviso}</div>}

      <NovaPergunta sessao={sessao} onCriada={atualizarLocal} />

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 1fr) minmax(360px, 1.3fr)', gap: 14, alignItems: 'start' }}>
        <div className="panel-card" style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div className="panel-title" style={{ margin: 0 }}>{equipe && todas ? 'Todas as perguntas' : 'Minhas perguntas'}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {equipe && (
                <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> todas
                </label>
              )}
              <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}>
                <option value="">Todos os status ({perguntas.length})</option>
                {Object.entries(STATUS_PERGUNTA).map(([k, v]) => <option key={k} value={k}>{v.label} ({contagem[k] || 0})</option>)}
              </select>
            </div>
          </div>
          {erro && <div style={{ color: '#c53030', fontSize: 13 }}>{erro}</div>}
          {carregando && !perguntas.length && <div style={{ fontSize: 13 }}>Carregando...</div>}
          {!carregando && !filtradas.length && !erro && <div style={{ fontSize: 13, color: 'var(--muted)' }}>Nenhuma pergunta.</div>}
          <div style={{ display: 'grid', gap: 6, maxHeight: 620, overflow: 'auto' }}>
            {filtradas.map((p) => (
              <div
                key={p.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelecionadaId(p.id)}
                onKeyDown={(e) => { if (e.key === 'Enter') setSelecionadaId(p.id); }}
                style={{ ...estilos.linha(p.id === selecionadaId), border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', display: 'grid', gap: 4 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
                  <strong>#{p.numero} · {CATEGORIAS_PERGUNTA.find((c) => c.chave === p.categoria)?.label || p.categoria}{p.referencia ? ` · ${p.referencia}` : ''}</strong>
                  <Selo status={p.status} />
                </div>
                <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.pergunta}</div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {equipe && todas ? `${p.usuario_nome || '-'} · ` : ''}{dataHora(p.criado_em)}
                  {equipe && p.avaliacao?.prioridade ? ` · prioridade ${p.avaliacao.prioridade}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
        {selecionada
          ? <DetalhePergunta key={selecionada.id} pergunta={selecionada} sessao={sessao} equipe={equipe} onAtualizada={atualizarLocal} />
          : <div className="panel-card" style={{ fontSize: 13, color: 'var(--muted)' }}>Selecione uma pergunta para ver a conversa.</div>}
      </div>
    </div>
  );
}
