import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

function useMicrofone(setTexto) {
  const [gravando, setGravando] = useState(false);
  const rec = useRef(null);
  const Rec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const disponivel = Boolean(Rec);
  useEffect(() => () => rec.current?.stop(), []);
  const toggleMic = () => {
    if (!Rec) return;
    if (gravando) { rec.current?.stop(); return; }
    const r = new Rec();
    r.lang = 'pt-BR';
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      const transcrito = Array.from(e.results).map((x) => x[0].transcript).join(' ');
      setTexto((prev) => (prev ? `${prev} ${transcrito}` : transcrito));
    };
    r.onend = () => setGravando(false);
    r.onerror = () => setGravando(false);
    r.start();
    rec.current = r;
    setGravando(true);
  };
  const pararMic = () => { rec.current?.stop(); };
  return { gravando, toggleMic, pararMic, disponivel };
}
import {
  CATEGORIAS_PERGUNTA,
  consumoIaMes,
  rotuloAtendente,
  criarPergunta,
  listarPerguntas,
  processarAgora,
  STATUS_PERGUNTA,
  ultimaRodadaIa,
} from '../services/iaPerguntasService';
import { LicoesAda } from '../components/AdaCorrecoes';
import { dataHora, DetalhePergunta, estilos, Selo, SeletorArquivos, SeletorAtendente } from '../components/PerguntaDetalhe';
import AdaPainel from '../components/AdaPainel';

// Paineis de uso/saldo de cada provedor (o valor real cobrado fica la).
const PAINEIS_PROVEDOR = {
  OPENAI: { rotulo: 'Painel de uso da OpenAI', url: 'https://platform.openai.com/usage' },
  KIMI: { rotulo: 'Console da Kimi (Moonshot)', url: 'https://platform.moonshot.ai/console' },
  CLAUDE: { rotulo: 'Uso do plano Claude', url: 'https://claude.ai/settings/usage' },
};
const CHAVE_PRECOS = 'ia_perguntas_preco_mtok';
const lerPrecos = () => { try { return JSON.parse(window.localStorage.getItem(CHAVE_PRECOS) || '{}'); } catch { return {}; } };
const mesAtual = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
const fmtTokens = (n) => Number(n || 0).toLocaleString('pt-BR');
const fmtReais = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Consumo do mes (so Gestao): tokens por atendente e por usuario, com valor estimado pelo preco informado
// (R$ por 1 milhao de tokens, guardado neste navegador). O Claude consome o plano, sem tokens gravados aqui.
function CardConsumoIa() {
  const [mes, setMes] = useState(mesAtual);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [precos, setPrecos] = useState(lerPrecos);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    let ativo = true;
    setErro('');
    consumoIaMes(mes).then((d) => { if (ativo) setDados(d); }).catch((e) => { if (ativo) setErro(e.message); });
    return () => { ativo = false; };
  }, [mes]);

  const definirPreco = (atendente, valor) => {
    const novo = { ...precos, [atendente]: valor };
    setPrecos(novo);
    try { window.localStorage.setItem(CHAVE_PRECOS, JSON.stringify(novo)); } catch { /* sem storage */ }
  };
  const custo = (atendente, tokens) => {
    const preco = Number(String(precos[atendente] ?? '').replace(',', '.'));
    return Number.isFinite(preco) && preco > 0 ? (tokens / 1e6) * preco : null;
  };
  const nuvem = (dados?.atendentes || []).filter((a) => !['CLAUDE', 'ADA'].includes(a.atendente));
  const totalTokens = nuvem.reduce((t, a) => t + a.tokens, 0);
  const custos = nuvem.map((a) => custo(a.atendente, a.tokens));
  const totalCusto = custos.some((c) => c != null) ? custos.reduce((t, c) => t + (c || 0), 0) : null;
  const ada = (dados?.atendentes || []).find((a) => a.atendente === 'ADA');
  const claude = (dados?.atendentes || []).find((a) => a.atendente === 'CLAUDE');
  const th = { textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid var(--border)', fontWeight: 600 };
  const td = { padding: '4px 8px', borderBottom: '1px solid var(--border)' };

  return (
    <div className="panel-card" style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="panel-title" style={{ margin: 0 }}>Consumo das IAs</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
          <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
          <button type="button" className="btn-secondary" onClick={() => setAberto((v) => !v)}>{aberto ? 'Ocultar detalhes' : 'Ver detalhes'}</button>
        </div>
      </div>
      {erro && <div style={{ color: '#c53030', fontSize: 13 }}>{erro}</div>}
      {!dados && !erro && <div style={{ fontSize: 13 }}>Carregando...</div>}
      {dados && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {[
            { titulo: 'Respondidas no mês', valor: dados.perguntas },
            { titulo: 'Tokens OpenAI + Kimi', valor: fmtTokens(totalTokens) },
            { titulo: 'Valor estimado', valor: totalCusto == null ? 'defina o preço' : fmtReais(totalCusto), nota: totalCusto == null ? 'em Ver detalhes' : '' },
            { titulo: 'Atendidas pelo Claude', valor: claude?.perguntas || 0, nota: 'consumo no plano Claude' },
            { titulo: 'Atendidas pela ADA', valor: ada?.perguntas || 0, nota: 'local, sem custo por pergunta' },
          ].map((k) => (
            <div key={k.titulo} style={{ flex: '1 1 150px', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px' }}>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>{k.titulo}</div>
              <div style={{ fontSize: 20, fontWeight: 700 }}>{k.valor}</div>
              {k.nota && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{k.nota}</div>}
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
        {Object.values(PAINEIS_PROVEDOR).map((p) => (
          <a key={p.url} href={p.url} target="_blank" rel="noreferrer">{p.rotulo} ↗</a>
        ))}
      </div>
      {dados && aberto && (
        <div style={{ display: 'grid', gap: 12, fontSize: 12 }}>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr><th style={th}>Atendente</th><th style={th}>Modelo</th><th style={th}>Respondidas</th><th style={th}>Tokens</th><th style={th}>R$ por 1 milhão de tokens</th><th style={th}>Estimado</th></tr></thead>
            <tbody>
              {['OPENAI', 'KIMI', 'CLAUDE', 'ADA'].map((chave) => {
                const a = dados.atendentes.find((x) => x.atendente === chave) || { perguntas: 0, tokens: 0, modelos: [] };
                const semPreco = chave === 'CLAUDE' || chave === 'ADA';
                const c = semPreco ? null : custo(chave, a.tokens);
                return (
                  <tr key={chave}>
                    <td style={td}>{rotuloAtendente(chave)}</td>
                    <td style={td}>{a.modelos.join(', ') || '-'}</td>
                    <td style={td}>{a.perguntas}</td>
                    <td style={td}>{chave === 'CLAUDE' ? 'no plano' : fmtTokens(a.tokens)}</td>
                    <td style={td}>
                      {semPreco ? '-' : (
                        <input style={{ width: 90 }} inputMode="decimal" placeholder="ex.: 15" value={precos[chave] ?? ''} onChange={(e) => definirPreco(chave, e.target.value)} />
                      )}
                    </td>
                    <td style={td}>{c == null ? '-' : fmtReais(c)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr><th style={th}>Usuário</th><th style={th}>Perguntas</th><th style={th}>Tokens OpenAI</th><th style={th}>Tokens Kimi</th><th style={th}>Estimado</th></tr></thead>
            <tbody>
              {dados.usuarios.map((u) => {
                const cs = ['OPENAI', 'KIMI'].map((k) => custo(k, u.porAtendente[k] || 0));
                return (
                  <tr key={u.usuario}>
                    <td style={td}>{u.usuario}</td>
                    <td style={td}>{u.perguntas}</td>
                    <td style={td}>{fmtTokens(u.porAtendente.OPENAI)}</td>
                    <td style={td}>{fmtTokens(u.porAtendente.KIMI)}</td>
                    <td style={td}>{cs.some((c) => c != null) ? fmtReais(cs.reduce((t, c) => t + (c || 0), 0)) : '-'}</td>
                  </tr>
                );
              })}
              {!dados.usuarios.length && <tr><td style={td} colSpan={5}>Nenhuma resposta neste mês.</td></tr>}
            </tbody>
          </table>
          <div style={{ color: 'var(--muted)' }}>
            Estimativa pelos tokens gravados em cada pergunta (entrada + saída somadas), com o preço que você informar (fica salvo neste navegador).
            O valor cobrado de verdade, que inclui também a Importação IA de tabelas, está no painel de cada provedor.
          </div>
        </div>
      )}
    </div>
  );
}

function NovaPergunta({ sessao, onCriada }) {
  const [categoria, setCategoria] = useState('FATURA');
  const [atendente, setAtendente] = useState('CLAUDE');
  const [referencia, setReferencia] = useState('');
  const [texto, setTexto] = useState('');
  const [arquivos, setArquivos] = useState([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const { gravando, toggleMic, pararMic, disponivel: micDisponivel } = useMicrofone(setTexto);
  const cat = CATEGORIAS_PERGUNTA.find((c) => c.chave === categoria);
  const dica = cat?.dicaReferencia || '';
  const placeholders = {
    FORMATAR_TABELA: 'Ex.: Formatar a tabela anexa da Transportadora X (origem Itajaí, B2C) no modelo Verum, vigência a partir de 01/01.',
    ANALISE: 'Ex.: Comparar o custo das transportadoras do anexo com o realizado de outubro por UF.',
  };

  const enviar = async (e) => {
    e.preventDefault();
    pararMic();
    setSalvando(true);
    setErro('');
    try {
      if (cat?.pedeAnexo && !arquivos.length) throw new Error('Anexe a tabela que deve ser formatada.');
      const nova = await criarPergunta({ sessao, categoria, referencia, pergunta: texto, arquivos, atendente });
      setTexto('');
      setReferencia('');
      setArquivos([]);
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
      <div className="perguntas-ia-campos">
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          Assunto
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            {CATEGORIAS_PERGUNTA.filter((c) => !c.interna).map((c) => <option key={c.chave} value={c.chave}>{c.label}</option>)}
          </select>
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          Referência
          <input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder={dica} />
        </label>
        <SeletorAtendente categoria={categoria} valor={atendente} onChange={setAtendente} />
      </div>
      <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
        Pergunta
        <div style={{ position: 'relative' }}>
          <textarea
            rows={4}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={placeholders[categoria] || 'Ex.: Por que o robô não auditou a fatura 123456 da FL Brasil? / Por que o AMD deste CT-e deu zero?'}
            style={{ width: '100%', paddingRight: micDisponivel ? 36 : undefined }}
          />
          {micDisponivel && (
            <button type="button" title={gravando ? 'Parar gravação' : 'Falar'} onClick={toggleMic} style={{ position: 'absolute', right: 6, bottom: 6, background: gravando ? '#e53e3e' : 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 6px', cursor: 'pointer', color: gravando ? '#fff' : 'var(--muted)', lineHeight: 1 }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="23" />
                <line x1="8" y1="23" x2="16" y2="23" />
              </svg>
            </button>
          )}
        </div>
      </label>
      <SeletorArquivos arquivos={arquivos} onChange={setArquivos} rotulo={cat?.pedeAnexo ? 'Anexar tabela (obrigatório)' : 'Anexar arquivos'} />
      {erro && <div style={{ color: '#c53030', fontSize: 13 }}>{erro}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>
          A IA passa de hora em hora, consulta os dados e responde aqui — com arquivos, quando for o caso (ex.: tabela pronta no modelo).
        </span>
        <button type="submit" className="btn-primary" disabled={salvando || texto.trim().length < 10}>
          {salvando ? 'Enviando...' : 'Enviar pergunta'}
        </button>
      </div>
    </form>
  );
}

export default function PerguntasIaPage({ sessao, abrir = null }) {
  const equipe = sessao?.perfil === 'GESTAO';
  const [todas, setTodas] = useState(equipe);
  const [filtroStatus, setFiltroStatus] = useState('');
  const [filtroSolicitante, setFiltroSolicitante] = useState('');
  const [perguntas, setPerguntas] = useState([]);
  const [selecionadaId, setSelecionadaId] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [rodada, setRodada] = useState(null);
  const [processando, setProcessando] = useState(false);
  const [aviso, setAviso] = useState('');

  // Pergunta aberta pelo chat da ADA (App.jsx).
  useEffect(() => { if (abrir?.id) setSelecionadaId(abrir.id); }, [abrir]);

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

  // Com pergunta na ADA (responde em minutos), atualiza mais rapido.
  const adaEmCurso = perguntas.some((p) => p.atendente === 'ADA' && ['PENDENTE', 'EM_ANALISE', 'EM_ANDAMENTO'].includes(p.status));
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    const timer = window.setInterval(carregar, adaEmCurso ? 10000 : 60000);
    return () => window.clearInterval(timer);
  }, [carregar, adaEmCurso]);

  const solicitantes = useMemo(() => [...new Set(perguntas.map((p) => p.usuario_nome || p.usuario_id).filter(Boolean))].sort(), [perguntas]);
  const filtradas = useMemo(() => perguntas.filter((p) => (!filtroStatus || p.status === filtroStatus) && (!filtroSolicitante || (p.usuario_nome || p.usuario_id) === filtroSolicitante)), [perguntas, filtroStatus, filtroSolicitante]);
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
      setAviso(r.pulou ? r.motivo : `IA processou: ${r.respondidas} respondida(s), ${r.erros} erro(s) de ${r.pendentes} na fila.`);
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
            Registre dúvidas e pedidos: faturas, auditoria, CT-es, tabelas, AMD, formatação de tabela no modelo Verum/AMD e análises.
            Anexe arquivos quando precisar. A IA passa de hora em hora, responde (com arquivos, se for o caso) e sinaliza quando depender da equipe.
          </p>
        </div>
        <div style={{ display: 'grid', gap: 6, justifyItems: 'end', fontSize: 12, color: 'var(--muted)' }}>
          <span>Última resposta da IA: {rodada ? `${dataHora(rodada.respondido_em)} · ${rodada.atendido_por}` : '-'}</span>
          {equipe && (
            <button type="button" className="btn-secondary" disabled={processando} onClick={rodarAgora}>
              {processando ? 'IA processando...' : 'Processar fila OpenAI/Kimi agora'}
            </button>
          )}
        </div>
      </div>
      {aviso && <div className="panel-card" style={{ fontSize: 13 }}>{aviso}</div>}

      {equipe && <CardConsumoIa />}
      {equipe && <LicoesAda sessao={sessao} versao={perguntas} onMudou={carregar} onAbrir={setSelecionadaId} />}

      {/* Gestão usa a ADA global (App.jsx); aqui ela duplicaria. */}
      {!equipe && <AdaPainel perguntas={perguntas} onAbrir={setSelecionadaId} />}

      <NovaPergunta sessao={sessao} onCriada={atualizarLocal} />

      <div className="perguntas-ia-colunas">
        <div className="panel-card" style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div className="panel-title" style={{ margin: 0 }}>{equipe && todas ? 'Todas as perguntas' : 'Minhas perguntas'}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {equipe && (
                <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> todas
                </label>
              )}
              {equipe && todas && solicitantes.length > 1 && (
                <select value={filtroSolicitante} onChange={(e) => setFiltroSolicitante(e.target.value)}>
                  <option value="">Todos os solicitantes</option>
                  {solicitantes.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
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
                  {p.qtd_anexos ? ` · 📎 ${p.qtd_anexos}` : ''}
                  {` · ${rotuloAtendente(p.atendente)}`}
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
