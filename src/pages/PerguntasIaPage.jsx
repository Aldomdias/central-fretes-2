import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  avaliarResposta,
  atendentesDaCategoria,
  CATEGORIAS_PERGUNTA,
  consumoIaMes,
  rotuloAtendente,
  criarPergunta,
  encerrarPergunta,
  listarPerguntas,
  marcarEmAndamento,
  processarAgora,
  reenviarParaIa,
  replicarPergunta,
  responderComoEquipe,
  STATUS_PERGUNTA,
  ultimaRodadaIa,
  urlAnexo,
} from '../services/iaPerguntasService';
import { CorrecaoMensagem, LicoesAda } from '../components/AdaCorrecoes';
import { pareceCorrecao, respondidaPorIa } from '../utils/adaCorrecoes';
import AdaEnviarTabela from '../components/AdaEnviarTabela';
import AdaPainel from '../components/AdaPainel';

const GERAR_TABELA = 'A ADA fez a triagem. Gere a tabela no modelo Verum seguindo as respostas desta conversa e não suponha o que não foi informado.';
const PASSAR_ADIANTE = 'A ADA não resolveu. Releia a conversa inteira e responda por completo o que foi pedido, consultando o sistema.';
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

function SeletorArquivos({ arquivos, onChange, rotulo = 'Anexar arquivos' }) {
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

function SeletorAtendente({ categoria, valor, onChange, rotulo = 'Quem atende' }) {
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

function Selo({ status }) {
  const s = STATUS_PERGUNTA[status] || { label: status, cor: '#718096' };
  return <span style={estilos.selo(s.cor)}>{s.label}</span>;
}

function NovaPergunta({ sessao, onCriada }) {
  const [categoria, setCategoria] = useState('FATURA');
  const [atendente, setAtendente] = useState('CLAUDE');
  const [referencia, setReferencia] = useState('');
  const [texto, setTexto] = useState('');
  const [arquivos, setArquivos] = useState([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const cat = CATEGORIAS_PERGUNTA.find((c) => c.chave === categoria);
  const dica = cat?.dicaReferencia || '';
  const placeholders = {
    FORMATAR_TABELA: 'Ex.: Formatar a tabela anexa da Transportadora X (origem Itajaí, B2C) no modelo Verum, vigência a partir de 01/01.',
    ANALISE: 'Ex.: Comparar o custo das transportadoras do anexo com o realizado de outubro por UF.',
  };

  const enviar = async (e) => {
    e.preventDefault();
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
        <textarea
          rows={4}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder={placeholders[categoria] || 'Ex.: Por que o robô não auditou a fatura 123456 da FL Brasil? / Por que o AMD deste CT-e deu zero?'}
        />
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

function DetalhePergunta({ pergunta, sessao, equipe, onAtualizada }) {
  const [texto, setTexto] = useState('');
  const [arquivos, setArquivos] = useState([]);
  const [atendente, setAtendente] = useState(pergunta.atendente || 'CLAUDE');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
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

  return (
    <div className="panel-card" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="panel-title" style={{ margin: 0 }}>
          #{pergunta.numero} · {CATEGORIAS_PERGUNTA.find((c) => c.chave === pergunta.categoria)?.label || pergunta.categoria}
          {pergunta.referencia ? ` · ${pergunta.referencia}` : ''}
        </div>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: 'var(--muted)' }}>
          {pergunta.origem?.tipo === 'FRACIONADO_PORTAL' && <span title="O resultado aparece também no Portal de tabelas fracionado">Origem: Portal fracionado ·</span>}
          Atendente: {rotuloAtendente(pergunta.atendente)}
          <Selo status={pergunta.status} />
        </span>
      </div>

      <div style={{ display: 'grid', gap: 8 }}>
        {mensagens.map((m, i) => (
          // eslint-disable-next-line react/no-array-index-key
          <div key={i}>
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
        ))}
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
          {reabrir && (
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Quer questionar a resposta ou pedir mais alguma coisa? Escreva abaixo (pode anexar arquivos): a solicitação é reaberta e volta para a IA com toda a conversa.
            </div>
          )}
          <textarea rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={reabrir ? 'Novo questionamento ou complemento...' : 'Complementar ou replicar (volta para a fila da IA)...'} />
          {temResposta && texto.trim() && (
            <label style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={correcao} onChange={(e) => setCorrecaoManual(e.target.checked)} />
              É uma correção: ensinar a ADA para os próximos casos (vale depois da aprovação da gestão)
            </label>
          )}
          <SeletorArquivos arquivos={arquivos} onChange={setArquivos} />
          <div style={{ maxWidth: 320 }}>
            <SeletorAtendente categoria={pergunta.categoria} valor={atendente} onChange={setAtendente} rotulo="Enviar para" />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button type="button" className="btn-primary" disabled={ocupado || !texto.trim()} onClick={() => executar(() => replicarPergunta({ pergunta, sessao, texto, arquivos, atendente, correcao }))}>
              {reabrir ? 'Reabrir e enviar para a IA' : 'Enviar para a IA'}
            </button>
            {pergunta.atendente === 'ADA' && reabrir && [['OPENAI', 'OpenAI'], ['KIMI', 'Kimi'], ['CLAUDE', 'Claude']].map(([chave, nome]) => (
              <button key={chave} type="button" className="btn-secondary" disabled={ocupado} title={`Envia a conversa inteira para ${nome}. A resposta ensina a ADA, a menos que seja avaliada com Não.`} onClick={() => executar(() => replicarPergunta({ pergunta, sessao, arquivos, atendente: chave, correcao: Boolean(texto.trim()) && correcao, texto: [texto.trim(), pergunta.categoria === 'FORMATAR_TABELA' ? GERAR_TABELA : PASSAR_ADIANTE].filter(Boolean).join('\n\n') }))}>
                {pergunta.categoria === 'FORMATAR_TABELA' ? 'Gerar a tabela com' : 'Não resolveu: passar para'} {nome}
              </button>
            ))}
            {equipe && (
              <button type="button" className="btn-secondary" disabled={ocupado || !texto.trim()} onClick={() => executar(() => responderComoEquipe({ pergunta, sessao, texto, arquivos }))}>
                Responder como equipe e encerrar
              </button>
            )}
            {equipe && !['EM_ANDAMENTO', 'ENCERRADA'].includes(pergunta.status) && (
              <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => marcarEmAndamento({ pergunta, sessao, texto }))} title="Avisa o solicitante que já começou (usa o texto digitado, se houver)">
                Marcar em andamento
              </button>
            )}
            {equipe && ['ERRO', 'AGUARDANDO_HUMANO', 'RESPONDIDA'].includes(pergunta.status) && (
              <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => executar(() => reenviarParaIa({ pergunta }))}>Reenviar para a IA</button>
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

  // Com pergunta na ADA (responde em minutos), atualiza mais rapido.
  const adaEmCurso = perguntas.some((p) => p.atendente === 'ADA' && ['PENDENTE', 'EM_ANALISE', 'EM_ANDAMENTO'].includes(p.status));
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    const timer = window.setInterval(carregar, adaEmCurso ? 10000 : 60000);
    return () => window.clearInterval(timer);
  }, [carregar, adaEmCurso]);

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

      <AdaPainel perguntas={perguntas} onAbrir={setSelecionadaId} />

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
