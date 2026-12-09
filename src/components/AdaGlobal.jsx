import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AdaAvatar from './AdaAvatar';
import AdaPainel from './AdaPainel';
import { DetalhePergunta, SeletorArquivos } from './PerguntaDetalhe';
import { buscarPergunta, CATEGORIAS_PERGUNTA, atendentesDaCategoria, criarPergunta, filaAda, resumoPerguntasChat, rotuloAtendente, STATUS_PERGUNTA } from '../services/iaPerguntasService';
import { situacaoAda } from '../utils/adaChat';
import { EM_CURSO } from '../utils/adaCorrecoes';

// So assuntos que a ADA atende (analise/estudo iria sozinha para o Claude, na nuvem).
const ASSUNTOS = CATEGORIAS_PERGUNTA.filter((c) => !c.interna && atendentesDaCategoria(c.chave).some((a) => a.chave === 'ADA'));
const emCurso = (p) => EM_CURSO.includes(p?.status);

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

const NEG_VAZIO = { transportadora: '', cidade: '', uf: '', canal: 'B2C', cnpj: '' };
const UFS = ['AC','AL','AM','AP','BA','CE','DF','ES','GO','MA','MG','MS','MT','PA','PB','PE','PI','PR','RJ','RN','RO','RR','RS','SC','SE','SP','TO'];

function CamposNegociacaoAda({ dados, onChange }) {
  const set = (campo) => (e) => onChange({ ...dados, [campo]: e.target.value });
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
        Transportadora *
        <input value={dados.transportadora} onChange={set('transportadora')} placeholder="Ex.: FL Brasil" />
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 6 }}>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Cidade de origem *
          <input value={dados.cidade} onChange={set('cidade')} placeholder="Ex.: São Paulo" />
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          UF
          <select value={dados.uf} onChange={set('uf')}>
            <option value="">—</option>
            {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
        <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
          Canal
          <select value={dados.canal} onChange={set('canal')}>
            <option value="B2C">B2C</option>
            <option value="ATACADO">Atacado</option>
            <option value="AMBOS">Ambos</option>
          </select>
        </label>
      </div>
      <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
        CNPJ (opcional)
        <input value={dados.cnpj} onChange={set('cnpj')} placeholder="00.000.000/0001-00" />
      </label>
    </div>
  );
}

function NovaConversa({ sessao, onCriada, textoRef, textoInicial = '', onTextoInicialUsado }) {
  const [categoria, setCategoria] = useState('GERAL');
  const [texto, setTexto] = useState(textoInicial);
  const [arquivos, setArquivos] = useState([]);
  const [dadosNeg, setDadosNeg] = useState(NEG_VAZIO);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const { gravando, toggleMic, pararMic, disponivel: micDisponivel } = useMicrofone(setTexto);
  // Sincroniza quando textoInicial muda (ADA aberta de outra tela).
  useEffect(() => { if (textoInicial) { setTexto(textoInicial); onTextoInicialUsado?.(); } }, [textoInicial]); // eslint-disable-line react-hooks/exhaustive-deps
  const pedeAnexo = ASSUNTOS.find((c) => c.chave === categoria)?.pedeAnexo;
  const ehFormatarTabela = categoria === 'FORMATAR_TABELA';
  const enviar = async () => {
    if (ocupado || !texto.trim()) return;
    pararMic();
    setOcupado(true);
    setErro('');
    try {
      if (pedeAnexo && !arquivos.length) throw new Error('Anexe a tabela.');
      if (ehFormatarTabela && !dadosNeg.transportadora.trim()) throw new Error('Informe a transportadora.');
      if (ehFormatarTabela && !dadosNeg.cidade.trim()) throw new Error('Informe a cidade de origem.');
      const nova = await criarPergunta({ sessao, categoria, pergunta: texto, arquivos, atendente: 'ADA', dadosNegociacao: ehFormatarTabela ? dadosNeg : null });
      setTexto('');
      setArquivos([]);
      setDadosNeg(NEG_VAZIO);
      onCriada(nova);
    } catch (e) { setErro(e.message); } finally { setOcupado(false); }
  };
  return (
    <form className="ada-chat-novo" onSubmit={(e) => { e.preventDefault(); enviar(); }}>
      <div>Pergunte sobre fatura, CT-e ou tabela. Informe o número quando tiver: a resposta traz os dados e as evidências do sistema.</div>
      <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
        Assunto
        <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          {ASSUNTOS.map((c) => <option key={c.chave} value={c.chave}>{c.label}</option>)}
        </select>
      </label>
      {ehFormatarTabela && <CamposNegociacaoAda dados={dadosNeg} onChange={setDadosNeg} />}
      <div style={{ position: 'relative' }}>
        <textarea
          ref={textoRef}
          rows={4}
          value={texto}
          aria-label="Pergunta para a ADA"
          placeholder="Ex.: Por que a fatura 123456 divergiu? Enter envia, Shift+Enter quebra a linha"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar(); } }}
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
      <SeletorArquivos arquivos={arquivos} onChange={setArquivos} rotulo={pedeAnexo ? 'Anexar tabela (obrigatório)' : 'Anexar arquivos'} />
      {ehFormatarTabela && <small style={{ color: 'var(--muted)' }}>Uma negociação em rascunho é criada assim que você enviar. A ADA formata e cadastra as rotas nela.</small>}
      {erro && <div role="alert" style={{ color: '#c53030' }}>{erro}</div>}
      <button type="submit" className="btn-primary" style={{ justifySelf: 'end' }} disabled={ocupado || !texto.trim()}>{ocupado ? 'Enviando...' : 'Enviar'}</button>
    </form>
  );
}

// ADA em todas as telas (Gestao): o robo e o chat, sobre a mesma fila de Perguntas para a IA.
export default function AdaGlobal({ sessao, onVerNaTela }) {
  const [aberto, setAberto] = useState(false);
  const [lista, setLista] = useState([]);
  const [fila, setFila] = useState([]);
  const [id, setId] = useState(null);
  const [pergunta, setPergunta] = useState(null);
  const [erro, setErro] = useState('');
  const [textoInicial, setTextoInicial] = useState('');
  const chat = useRef(null);
  const corpo = useRef(null);
  const textoRef = useRef(null);
  const focoAntes = useRef(null);
  const idAtual = useRef(null);
  idAtual.current = id;

  const abrir = useCallback((perguntaId) => {
    focoAntes.current = document.activeElement;
    if (perguntaId) setId(perguntaId);
    setAberto(true);
  }, []);
  const fechar = useCallback(() => {
    setAberto(false);
    // O robo so volta a existir depois de fechar.
    setTimeout(() => {
      const antes = focoAntes.current;
      (antes?.isConnected && antes !== document.body ? antes : document.querySelector('.ada-corpo, .ada-chamar'))?.focus?.();
    }, 0);
  }, []);

  useEffect(() => {
    const tecla = (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === 'KeyA' || String(e.key).toLowerCase() === 'a')) {
        e.preventDefault();
        if (e.repeat) return;
        if (aberto) fechar(); else abrir();
      } else if (e.key === 'Escape' && aberto && !e.defaultPrevented) {
        // Campo ou janela de fora do chat usa o proprio Esc.
        const dentro = chat.current?.contains(e.target);
        if (dentro || !e.target?.closest?.('input,textarea,select,[role="dialog"]')) fechar();
      }
    };
    // Evento global: qualquer tela pode abrir a ADA com texto pre-preenchido.
    const abrirComTexto = (e) => {
      setId(null);
      setTextoInicial(e.detail?.texto || '');
      abrir();
    };
    window.addEventListener('keydown', tecla);
    window.addEventListener('ada:abrir', abrirComTexto);
    return () => { window.removeEventListener('keydown', tecla); window.removeEventListener('ada:abrir', abrirComTexto); };
  }, [aberto, abrir, fechar]);

  useEffect(() => {
    if (aberto) setTimeout(() => (textoRef.current || chat.current?.querySelector('textarea') || chat.current)?.focus(), 0);
  }, [aberto, id]);

  // Leitura leve; rapida so com pergunta em curso. A conversa inteira so com o chat aberto.
  const carregar = useCallback(async () => {
    try {
      const l = await resumoPerguntasChat({ sessao });
      setLista(l);
      if (aberto || l.some((p) => p.atendente === 'ADA' && emCurso(p))) setFila(await filaAda());
      if (aberto && id) {
        const p = await buscarPergunta(id);
        if (idAtual.current === id) setPergunta(p);
      }
      setErro('');
    } catch (e) { setErro(e.message); }
  }, [sessao, aberto, id]);
  const algumaEmCurso = lista.some((p) => p.atendente === 'ADA' && emCurso(p)) || emCurso(pergunta);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden) carregar(); }, algumaEmCurso ? 10000 : 60000);
    return () => window.clearInterval(timer);
  }, [carregar, algumaEmCurso]);

  // Rola para a ultima mensagem quando chega coisa nova.
  const atual = pergunta?.id === id ? pergunta : null;
  const qtd = atual?.mensagens?.length || 0;
  useEffect(() => {
    if (!aberto) return;
    const ultima = [...(corpo.current?.querySelectorAll('.ada-chat-msg') || [])].pop();
    if (ultima) corpo.current.scrollTop += ultima.getBoundingClientRect().top - corpo.current.getBoundingClientRect().top - 12;
  }, [aberto, id, qtd]);

  const atualizada = (p) => { setPergunta(p); setId(p.id); carregar(); };
  const situacao = situacaoAda(fila, id);
  const daAda = !atual || atual.atendente === 'ADA';
  const processando = fila.some((p) => p.status === 'EM_ANALISE');

  return (
    <>
      <AdaPainel perguntas={lista} onAbrir={abrir} onFalar={() => abrir()} oculta={aberto} />
      {createPortal(
        <section ref={chat} className="ada-chat" hidden={!aberto} role="dialog" aria-label="Chat com a ADA" tabIndex={-1}>
          <div className="ada-chat-topo">
            <AdaAvatar estado={processando ? 'processando' : 'ocioso'} tamanho={30} />
            <h2>ADA</h2>
            <span style={{ fontSize: 11, color: 'var(--muted)' }}>Alt+A abre e fecha</span>
            <button type="button" className="ada-chat-fechar" onClick={fechar} aria-label="Fechar o chat" title="Fechar (Esc)">✕</button>
          </div>
          <div className="ada-chat-barra">
            <select value={id || ''} aria-label="Conversas" onChange={(e) => { setId(e.target.value || null); setPergunta(null); }}>
              <option value="">Nova conversa</option>
              {id && !lista.some((p) => p.id === id) && <option value={id}>#{atual?.numero || '...'}</option>}
              {lista.map((p) => <option key={p.id} value={p.id}>{`#${p.numero} · ${STATUS_PERGUNTA[p.status]?.label || p.status} · ${rotuloAtendente(p.atendente)} · ${String(p.pergunta || '').slice(0, 50)}`}</option>)}
            </select>
            {id && <button type="button" className="btn-secondary" onClick={() => { setId(null); setPergunta(null); }}>Nova</button>}
            {id && <button type="button" className="btn-secondary" title="Abrir em Perguntas para a IA" onClick={() => { onVerNaTela(id); fechar(); }}>Ver na tela</button>}
          </div>
          {daAda && (!atual || emCurso(atual)) && <div role="status" className={`ada-chat-situacao ${['desligada', 'demorando'].includes(situacao.tipo) ? 'alerta' : ''}`}>{situacao.texto}</div>}
          <div ref={corpo} className="ada-chat-corpo">
            {erro && <div role="alert" style={{ color: '#c53030', fontSize: 13, marginBottom: 8 }}>{erro}</div>}
            {!id && <NovaConversa sessao={sessao} onCriada={atualizada} textoRef={textoRef} textoInicial={textoInicial} onTextoInicialUsado={() => setTextoInicial('')} />}
            {id && !atual && !erro && <div style={{ fontSize: 13 }}>Carregando...</div>}
            {atual && <DetalhePergunta key={atual.id} chat pergunta={atual} sessao={sessao} equipe onAtualizada={atualizada} />}
          </div>
        </section>,
        document.body,
      )}
    </>
  );
}
