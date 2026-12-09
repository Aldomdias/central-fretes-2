import { useEffect, useRef, useState } from 'react';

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
  avaliarResposta,
  atendentesDaCategoria,
  CATEGORIAS_PERGUNTA,
  encerrarPergunta,
  marcarEmAndamento,
  reenviarParaIa,
  replicarPergunta,
  responderComoEquipe,
  rotuloAtendente,
  STATUS_PERGUNTA,
  urlAnexo,
} from '../services/iaPerguntasService';
import { pareceCorrecao, respondidaPorIa } from '../utils/adaCorrecoes';
import { CorrecaoMensagem } from './AdaCorrecoes';
import AdaEnviarTabela from './AdaEnviarTabela';

const DESTINOS = [['OPENAI', 'OpenAI'], ['KIMI', 'Kimi'], ['CLAUDE', 'Claude']];
const NAO_ATENDEU = 'A ADA não atendeu a tempo. Releia a conversa inteira e responda por completo o que foi pedido, consultando o sistema.';
const GERAR_SEM_ADA = 'A ADA não atendeu a tempo. Gere a tabela no modelo Verum com o que está nesta conversa, pergunte o que faltar e não suponha o que não foi informado.';
const GERAR_TABELA = 'A ADA fez a triagem. Gere a tabela no modelo Verum seguindo as respostas desta conversa e não suponha o que não foi informado.';
const PASSAR_ADIANTE = 'A ADA não resolveu. Releia a conversa inteira e responda por completo o que foi pedido, consultando o sistema.';
export const dataHora = (v) => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-');

function proximaPassagem() {
  const d = new Date();
  d.setMinutes(5, 0, 0);
  if (d.getTime() <= Date.now()) d.setHours(d.getHours() + 1);
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

const COR_IA = {
  ADA: '#7c3aed',
  OPENAI: '#059669',
  CLAUDE: '#d97706',
  KIMI: '#2563eb',
  HUMANO: '#2f855a',
};

function corIa(nome) {
  if (!nome) return 'var(--brand)';
  const n = String(nome).toUpperCase();
  if (n.includes('ADA')) return COR_IA.ADA;
  if (n.includes('OPENAI')) return COR_IA.OPENAI;
  if (n.includes('CLAUDE')) return COR_IA.CLAUDE;
  if (n.includes('KIMI')) return COR_IA.KIMI;
  return 'var(--brand)';
}

function labelIaBadge(nome) {
  if (!nome) return 'IA';
  const n = String(nome).toUpperCase();
  if (n.includes('ADA')) return 'ADA';
  if (n.includes('OPENAI')) return 'OpenAI';
  if (n.includes('CLAUDE')) return 'Claude';
  if (n.includes('KIMI')) return 'Kimi';
  return nome.replace(/^IA\s*\(/, '').replace(/\)$/, '');
}

const CHIP = (cor, label) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', padding: '1px 7px', borderRadius: 999, background: cor, color: '#fff', fontWeight: 700, fontSize: 10, lineHeight: '16px', flexShrink: 0 }}>{label}</span>
);

export const estilos = {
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

const tamanho = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);

function ListaAnexos({ anexos }) {
  if (!Array.isArray(anexos) || !anexos.length) return null;
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
      {anexos.map((a) => (
        <a
          key={a.path || a.nome}
          href={urlAnexo(a)}
          target="_blank"
          rel="noreferrer"
          download={a.nome}
          style={{ fontSize: 12, padding: '4px 8px', border: '1px solid var(--border)', borderRadius: 6, textDecoration: 'none', color: 'var(--brand)', background: 'var(--panel)' }}
        >
          📎 {a.nome} <span style={{ color: 'var(--muted)' }}>({tamanho(a.tamanho)})</span>
        </a>
      ))}
    </div>
  );
}

export function SeletorArquivos({ arquivos, onChange, rotulo = 'Anexar arquivos' }) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 }}>
      <label className="btn-secondary" style={{ cursor: 'pointer' }}>
        {rotulo}
        <input
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => { onChange([...arquivos, ...Array.from(e.target.files || [])]); e.target.value = ''; }}
        />
      </label>
      {arquivos.map((f, i) => (
        // eslint-disable-next-line react/no-array-index-key
        <span key={i} style={{ padding: '2px 6px', border: '1px solid var(--border)', borderRadius: 6 }}>
          {f.name} ({tamanho(f.size)})
          <button type="button" className="btn-link" onClick={() => onChange(arquivos.filter((_, j) => j !== i))} aria-label={`Remover ${f.name}`}> ✕</button>
        </span>
      ))}
    </div>
  );
}

export function SeletorAtendente({ categoria, valor, onChange, rotulo = 'Quem atende' }) {
  const opcoes = atendentesDaCategoria(categoria);
  const atual = opcoes.some((o) => o.chave === valor) ? valor : 'CLAUDE';
  return (
    <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
      {rotulo}
      <select value={atual} onChange={(e) => onChange(e.target.value)} title={opcoes.find((o) => o.chave === atual)?.descricao}>
        {opcoes.map((o) => <option key={o.chave} value={o.chave}>{o.label}</option>)}
      </select>
      <span style={{ color: 'var(--muted)' }}>{opcoes.find((o) => o.chave === atual)?.descricao}</span>
    </label>
  );
}

export function Selo({ status }) {
  const s = STATUS_PERGUNTA[status] || { label: status, cor: '#718096' };
  return <span style={estilos.selo(s.cor)}>{s.label}</span>;
}

// chat: versao enxuta usada no chat da ADA (mesma fila e mesmas acoes; as acoes de equipe ficam na tela).
export function DetalhePergunta({ pergunta, sessao, equipe, onAtualizada, chat = false, podePassar = true }) {
  const [texto, setTexto] = useState('');
  const [arquivos, setArquivos] = useState([]);
  const [atendente, setAtendente] = useState(pergunta.atendente || 'CLAUDE');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const { gravando, toggleMic, pararMic, disponivel: micDisponivel } = useMicrofone(setTexto);
  const dono = String(pergunta.usuario_id || '') === String(sessao?.id || '');
  const mensagens = pergunta.mensagens?.length ? pergunta.mensagens : [{ autor: 'usuario', nome: pergunta.usuario_nome, texto: pergunta.pergunta, em: pergunta.criado_em }];
  const av = pergunta.avaliacao || {};
  // Ja respondida/encerrada: escrever de novo reabre a solicitacao e devolve para a IA.
  const reabrir = ['RESPONDIDA', 'ENCERRADA', 'AGUARDANDO_HUMANO', 'ERRO'].includes(pergunta.status);

  // Marcada sozinha quando o texto parece correcao; a pessoa pode mudar.
  const [correcaoManual, setCorrecaoManual] = useState(null);
  const temResposta = respondidaPorIa(pergunta);
  const correcao = temResposta && (correcaoManual ?? pareceCorrecao(texto));

  const executar = async (acao) => {
    pararMic();
    setOcupado(true);
    setErro('');
    try {
      const atual = await acao();
      setTexto('');
      setCorrecaoManual(null);
      setArquivos([]);
      onAtualizada(atual);
    } catch (err) {
      setErro(err.message);
    } finally {
      setOcupado(false);
    }
  };

  const enviar = () => executar(() => replicarPergunta({ pergunta, sessao, texto, arquivos, atendente: chat ? null : atendente, correcao }));
  // No chat: Enter envia, Shift+Enter quebra a linha.
  const aoTeclar = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!ocupado && texto.trim()) enviar();
  };

  return (
    <div className={chat ? 'ada-chat-conversa' : 'panel-card'} style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="panel-title" style={{ margin: 0 }}>
          #{pergunta.numero} · {CATEGORIAS_PERGUNTA.find((c) => c.chave === pergunta.categoria)?.label || pergunta.categoria}
          {pergunta.referencia ? ` · ${pergunta.referencia}` : ''}
        </div>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: 'var(--muted)' }}>
          {pergunta.origem?.tipo === 'FRACIONADO_PORTAL' && <span title="O resultado aparece também no Portal de tabelas fracionado">Origem: Portal fracionado ·</span>}
          {pergunta.origem?.negociacao_id && (
            <a href={`/tabelas/negociacoes/${pergunta.origem.negociacao_id}`} target="_blank" rel="noreferrer" style={{ color: 'var(--accent, #3182ce)', textDecoration: 'none', fontWeight: 500 }}>
              Ver negociação ↗
            </a>
          )}
          Atendente: {rotuloAtendente(pergunta.atendente)}
          <Selo status={pergunta.status} />
        </span>
      </div>

      <div style={{ display: 'grid', gap: 10 }} {...(chat ? { role: 'log', 'aria-label': 'Conversa com a ADA' } : {})}>
        {mensagens.map((m, i) => {
          const eIa = m.autor === 'ia';
          const eHumano = m.autor === 'humano';
          const eUsuario = !eIa && !eHumano;
          const ultimaIa = eIa && mensagens.slice(i + 1).every((x) => x.autor !== 'ia');
          const corBordo = eIa ? corIa(m.nome) : eHumano ? COR_IA.HUMANO : undefined;

          if (chat) {
            return (
              // eslint-disable-next-line react/no-array-index-key
              <div key={i} className={`ada-chat-msg ada-chat-msg-${m.autor}`}>
                <div style={estilos.meta}>
                  {m.autor === 'ia' ? (m.nome || 'IA') : m.autor === 'humano' ? `Equipe · ${m.nome || ''}` : (m.nome || 'Usuário')} · {dataHora(m.em)}
                </div>
                <div style={m.tipo === 'andamento' ? { ...estilos.bolha(m.autor), borderLeft: '4px solid #6b46c1' } : estilos.bolha(m.autor)}>
                  {m.tipo === 'andamento' && <strong style={{ color: '#6b46c1' }}>⏳ Em andamento · </strong>}
                  {m.texto}
                  <ListaAnexos anexos={m.anexos} />
                  <CorrecaoMensagem pergunta={pergunta} mensagem={m} indice={i} sessao={sessao} ocupado={ocupado} executar={executar} />
                </div>
              </div>
            );
          }

          return (
            // eslint-disable-next-line react/no-array-index-key
            <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: eUsuario ? 'flex-end' : 'flex-start', gap: 3 }}>
              {/* cabeçalho da mensagem */}
              <div style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: 11, color: 'var(--muted)' }}>
                {eIa && CHIP(corBordo, labelIaBadge(m.nome))}
                {eHumano && CHIP(COR_IA.HUMANO, 'Equipe')}
                <span>{eIa ? '' : (m.nome || (eHumano ? '' : 'Usuário'))}{eHumano ? (m.nome ? ` ${m.nome}` : '') : ''}</span>
                <span>·</span>
                <span>{dataHora(m.em)}</span>
                {ultimaIa && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '1px 7px', borderRadius: 999, background: '#d97706', color: '#fff', fontWeight: 700, fontSize: 10, lineHeight: '16px' }}>
                    ✓ Resposta atual
                  </span>
                )}
              </div>
              {/* bolha */}
              <div style={{
                maxWidth: '88%',
                padding: '10px 14px',
                borderRadius: eUsuario ? '12px 12px 0 12px' : '0 12px 12px 12px',
                whiteSpace: 'pre-wrap',
                lineHeight: 1.5,
                fontSize: 13,
                background: eUsuario ? 'var(--panel-soft)' : 'var(--panel)',
                border: ultimaIa ? `2px solid ${corBordo}` : '1px solid var(--border)',
                borderLeft: !eUsuario && corBordo ? `4px solid ${corBordo}` : undefined,
              }}>
                {m.tipo === 'andamento' && <strong style={{ color: '#6b46c1' }}>⏳ Em andamento · </strong>}
                {m.texto}
                <ListaAnexos anexos={m.anexos} />
                <CorrecaoMensagem pergunta={pergunta} mensagem={m} indice={i} sessao={sessao} ocupado={ocupado} executar={executar} />
              </div>
            </div>
          );
        })}
        {['PENDENTE', 'EM_ANALISE'].includes(pergunta.status) && (
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            {pergunta.status === 'EM_ANALISE' ? 'A IA está trabalhando nesta solicitação.' : (pergunta.atendente === 'ADA' ? 'Na fila da ADA: responde em poucos minutos com o worker ligado.' : `Na fila da IA — próxima passagem por volta de ${proximaPassagem()}.`)}
          </div>
        )}
        {pergunta.status === 'EM_ANDAMENTO' && (
          <div style={{ fontSize: 12, color: '#6b46c1' }}>
            Em andamento desde {dataHora(pergunta.em_analise_desde)}{pergunta.atendido_por ? ` · ${pergunta.atendido_por}` : ''}. A resposta aparece aqui quando concluir.
          </div>
        )}
        {pergunta.status === 'ERRO' && <div style={{ fontSize: 12, color: '#c53030' }}>A IA não conseguiu responder: {pergunta.erro}</div>}
      </div>

      {(dono || equipe) && <AdaEnviarTabela pergunta={pergunta} sessao={sessao} />}

      {equipe && !chat && pergunta.avaliacao && (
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

      {pergunta.respondido_em && (dono || equipe) && pergunta.util == null && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
          A resposta ajudou?{pergunta.atendente !== 'ADA' ? ' (Sem avaliação, ensina a ADA; com Não, deixa de ensinar)' : ''}
          <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => avaliarResposta({ pergunta, util: true }))}>Sim</button>
          <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => avaliarResposta({ pergunta, util: false }))}>Não</button>
        </div>
      )}
      {pergunta.util != null && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Avaliação: {pergunta.util ? 'ajudou' : 'não ajudou'}{(dono || equipe) && <button type="button" className="btn-link" disabled={ocupado} onClick={() => executar(() => avaliarResposta({ pergunta, util: !pergunta.util }))}> Mudar para {pergunta.util ? '“Não”' : '“Sim”'}</button>}</div>}

      {(dono || equipe) && (
        <div style={{ display: 'grid', gap: 8 }}>
          {reabrir && !chat && (
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Quer questionar a resposta ou pedir mais alguma coisa? Escreva abaixo (pode anexar arquivos): a solicitação é reaberta e volta para a IA com toda a conversa.
            </div>
          )}
          <div style={{ position: 'relative' }}>
            <textarea rows={chat ? 2 : 3} value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={chat ? aoTeclar : undefined} aria-label="Mensagem" placeholder={chat ? `Responder (${rotuloAtendente(pergunta.atendente)})... Enter envia` : reabrir ? 'Novo questionamento ou complemento...' : 'Complementar ou replicar (volta para a fila da IA)...'} style={{ width: '100%', paddingRight: micDisponivel ? 36 : undefined }} />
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
          {temResposta && texto.trim() && (
            <label style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={correcao} onChange={(e) => setCorrecaoManual(e.target.checked)} />
              É uma correção: ADA absorve imediatamente e a gestão pode revisar no Monitor
            </label>
          )}
          <SeletorArquivos arquivos={arquivos} onChange={setArquivos} />
          {!chat && (
            <div style={{ maxWidth: 320 }}>
              <SeletorAtendente categoria={pergunta.categoria} valor={atendente} onChange={setAtendente} rotulo="Enviar para" />
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button type="button" className="btn-primary" disabled={ocupado || !texto.trim()} onClick={enviar}>
              {chat ? 'Enviar' : reabrir ? 'Reabrir e enviar para a IA' : 'Enviar para a IA'}
            </button>
            {pergunta.atendente === 'ADA' && reabrir && DESTINOS.map(([chave, nome]) => (
              <button key={chave} type="button" className="btn-secondary" disabled={ocupado} title={`Envia a conversa inteira para ${nome}. A resposta ensina a ADA, a menos que seja avaliada com Não.`} onClick={() => executar(() => replicarPergunta({ pergunta, sessao, arquivos, atendente: chave, correcao: Boolean(texto.trim()) && correcao, texto: [texto.trim(), pergunta.categoria === 'FORMATAR_TABELA' ? GERAR_TABELA : PASSAR_ADIANTE].filter(Boolean).join('\n\n') }))}>
                {pergunta.categoria === 'FORMATAR_TABELA' ? 'Gerar a tabela com' : 'Não resolveu: passar para'} {nome}
              </button>
            ))}
            {chat && pergunta.atendente === 'ADA' && pergunta.status === 'PENDENTE' && podePassar && DESTINOS.map(([chave, nome]) => (
              <button key={chave} type="button" className="btn-secondary" disabled={ocupado} title={`Tira da fila da ADA e envia a conversa inteira para ${nome}.`} onClick={() => executar(() => replicarPergunta({ pergunta, sessao, arquivos, atendente: chave, soSePendente: true, texto: [texto.trim(), pergunta.categoria === 'FORMATAR_TABELA' ? GERAR_SEM_ADA : NAO_ATENDEU].filter(Boolean).join('\n\n') }))}>
                Passar para {nome}
              </button>
            ))}
            {equipe && !chat && (
              <button type="button" className="btn-secondary" disabled={ocupado || !texto.trim()} onClick={() => executar(() => responderComoEquipe({ pergunta, sessao, texto, arquivos }))}>
                Responder como equipe e encerrar
              </button>
            )}
            {equipe && !chat && !['EM_ANDAMENTO', 'ENCERRADA'].includes(pergunta.status) && (
              <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => marcarEmAndamento({ pergunta, sessao, texto }))} title="Avisa o solicitante que já começou (usa o texto digitado, se houver)">
                Marcar em andamento
              </button>
            )}
            {equipe && (chat ? pergunta.status === 'ERRO' : ['ERRO', 'AGUARDANDO_HUMANO', 'RESPONDIDA'].includes(pergunta.status)) && (
              <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => reenviarParaIa({ pergunta }))}>{chat ? 'Tentar de novo' : 'Reenviar para a IA'}</button>
            )}
            {pergunta.status !== 'ENCERRADA' && (
              <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => encerrarPergunta({ pergunta }))}>Encerrar</button>
            )}
          </div>
        </div>
      )}
      {erro && <div style={{ color: '#c53030', fontSize: 13 }}>{erro}</div>}
    </div>
  );
}
