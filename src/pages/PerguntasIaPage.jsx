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
  listarTransportadorasComTabelaFisica,
  listarOrigensTabelaFisica,
  buscarDadosValidacaoTabela,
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

const CANAIS_NEG = ['B2C', 'ATACADO', 'B2C+ATACADO'];

const SUGESTOES_PERGUNTA = {
  VALIDAR_TABELA: [
    'Verificar se todas as faixas de peso e valores estão corretos.',
    'Conferir se as taxas (GRIS, ad valorem, TDA, pedágio) batem com o original.',
    'Identificar rotas que estão no original mas faltam no cadastro.',
  ],
  FORMATAR_TABELA: [
    'Formatar a tabela anexa no modelo Verum/AMD e importar na negociação.',
    'Formatar a tabela com grossup de ICMS {%} e importar na negociação.',
    'Converter a tabela (B2C e ATACADO na mesma planilha) e criar uma negociação para cada canal.',
  ],
  TABELA: [
    'Qual é a taxa atual de {transportadora} para a rota {origem} → {destino}?',
    'Comparar as tabelas vigentes de {transportadora A} e {transportadora B} para a rota {origem}.',
    'Verificar se a tabela de {transportadora} cobre todas as cidades de {UF}.',
  ],
  FATURA: [
    'Por que a fatura {número} ainda não foi auditada?',
    'Verificar divergência no CT-e {chave} da fatura {número}.',
    'A fatura {número} está liberada para pagamento?',
  ],
  AUDITORIA: [
    'Por que o robô não processou a fatura {número}?',
    'Verificar por que o AMD do CT-e {chave} deu zero.',
    'Listar CT-es da fatura {número} com diferença de valor acima de {R$}.',
  ],
  CTE: [
    'O CT-e {chave} está entregue no sistema?',
    'Por que o CT-e {chave} aparece sem tracking?',
    'Verificar CT-e {chave}: chave correta, transportadora e valores batem com a NF?',
  ],
  AMD: [
    'Recalcular o AMD do CT-e {chave} (cubagem {fator}).',
    'Por que o AMD da fatura {número} ficou diferente do esperado?',
    'Listar CT-es da fatura {número} em que o AMD ficou zerado.',
  ],
  ANALISE: [
    'Comparar o custo simulado de {transportadora} com o realizado de {mês} por UF.',
    'Analisar o saving potencial de migrar {volume} kg/mês para {transportadora}.',
    'Qual transportadora tem o menor custo para a rota {origem} → {UF destino} no canal {canal}?',
  ],
};

function CamposValidarTabela({ dados, onChange }) {
  const [transportadoras, setTransportadoras] = useState([]);
  const [origens, setOrigens] = useState([]);
  const [preview, setPreview] = useState(null);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    listarTransportadorasComTabelaFisica().then(setTransportadoras).catch(() => {});
  }, []);

  useEffect(() => {
    if (!dados.transportadoraId) { setOrigens([]); setPreview(null); return; }
    listarOrigensTabelaFisica(dados.transportadoraId).then(setOrigens).catch(() => {});
    setPreview(null);
    onChange({ ...dados, origem: '', fisicas: [], negociacoes: [] });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados.transportadoraId]);

  useEffect(() => {
    if (!dados.transportadoraId || !dados.origem) { setPreview(null); return; }
    setCarregando(true);
    buscarDadosValidacaoTabela(dados.transportadoraId, dados.transportadoraNome, dados.origem)
      .then((r) => {
        onChange({ ...dados, fisicas: r.fisicas, negociacoes: r.negociacoes });
        setPreview(r);
      })
      .catch(() => setPreview(null))
      .finally(() => setCarregando(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados.transportadoraId, dados.origem]);

  const setT = (e) => {
    const sel = transportadoras.find((t) => t.transportadora_id === e.target.value);
    onChange({ ...dados, transportadoraId: e.target.value, transportadoraNome: sel?.transportadora_nome || '', origem: '', fisicas: [], negociacoes: [] });
  };
  const setO = (e) => onChange({ ...dados, origem: e.target.value, fisicas: [], negociacoes: [] });

  const fis = preview?.fisicas?.[0];
  const negs = preview?.negociacoes || [];

  return (
    <div style={{ display: 'grid', gap: 8, padding: '10px 12px', background: 'var(--surface-alt, var(--surface))', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}>
      <div style={{ fontWeight: 600, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Tabela a validar</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
        <label style={{ display: 'grid', gap: 3 }}>
          Transportadora *
          <select value={dados.transportadoraId || ''} onChange={setT}>
            <option value="">Selecione...</option>
            {transportadoras.map((t) => (
              <option key={t.transportadora_id} value={t.transportadora_id}>{t.transportadora_nome}</option>
            ))}
          </select>
          {!transportadoras.length && <span style={{ color: 'var(--muted)', fontSize: 11 }}>Nenhuma transportadora com tabela física cadastrada.</span>}
        </label>
        <label style={{ display: 'grid', gap: 3 }}>
          Origem *
          <select value={dados.origem || ''} onChange={setO} disabled={!origens.length}>
            <option value="">Selecione...</option>
            {origens.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
      </div>
      {carregando && <div style={{ color: 'var(--muted)' }}>Buscando tabela...</div>}
      {!carregando && preview && (
        <div style={{ display: 'grid', gap: 4, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 10px' }}>
          <div style={{ fontWeight: 600 }}>Tabela que será verificada</div>
          {fis ? (
            <div>
              <span style={{ color: 'var(--accent, #3182ce)' }}>📄 {fis.nome_arquivo}</span>
              {fis.data_documento && <span style={{ color: 'var(--muted)' }}> · vigência {fis.data_documento}</span>}
              {fis.enviado_em && <span style={{ color: 'var(--muted)' }}> · enviada em {fis.enviado_em.slice(0, 10)}</span>}
              {fis.observacao && <div style={{ color: 'var(--muted)', fontSize: 11 }}>{fis.observacao}</div>}
            </div>
          ) : (
            <div style={{ color: '#c53030' }}>Nenhum arquivo físico cadastrado para esta origem.</div>
          )}
          {negs.length > 0 && (
            <div style={{ marginTop: 4 }}>
              <div style={{ color: 'var(--muted)', marginBottom: 2 }}>Negociações no sistema ({negs.length}):</div>
              {negs.map((n) => (
                <div key={n.id} style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {n.transportadora} · {n.canal} · {n.origem} · AMD {n.numero_amd || '-'} · {n.status_gestao || '-'}
                </div>
              ))}
            </div>
          )}
          {negs.length === 0 && <div style={{ color: 'var(--muted)', fontSize: 11 }}>Nenhuma negociação encontrada nesta origem — a IA usará o cadastro vigente (origens/rotas/cotacoes).</div>}
        </div>
      )}
    </div>
  );
}

function CamposNegociacao({ dados, onChange }) {
  const set = (k) => (e) => onChange({ ...dados, [k]: e.target.value });
  return (
    <div style={{ display: 'grid', gap: 8, padding: '10px 12px', background: 'var(--surface-alt, var(--surface))', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}>
      <div style={{ fontWeight: 600, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>Dados da negociação (criada automaticamente)</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
        <label style={{ display: 'grid', gap: 3 }}>
          Transportadora *
          <input value={dados.transportadora || ''} onChange={set('transportadora')} placeholder="Ex.: PATRUS TRANSPORTES URGENTES" />
        </label>
        <label style={{ display: 'grid', gap: 3 }}>
          Cidade de origem *
          <input value={dados.cidade || ''} onChange={set('cidade')} placeholder="Ex.: Contagem" />
        </label>
        <label style={{ display: 'grid', gap: 3 }}>
          UF
          <input value={dados.uf || ''} onChange={set('uf')} placeholder="Ex.: MG" maxLength={2} style={{ width: 60 }} />
        </label>
        <label style={{ display: 'grid', gap: 3 }}>
          Canal *
          <select value={dados.canal || 'B2C'} onChange={set('canal')}>
            {CANAIS_NEG.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label style={{ display: 'grid', gap: 3 }}>
          CNPJ (opcional)
          <input value={dados.cnpj || ''} onChange={set('cnpj')} placeholder="00.000.000/0001-00" />
        </label>
      </div>
    </div>
  );
}

function NovaPergunta({ sessao, onCriada }) {
  const [categoria, setCategoria] = useState('FATURA');
  const [atendente, setAtendente] = useState('CLAUDE');
  const [referencia, setReferencia] = useState('');
  const [texto, setTexto] = useState('');
  const [arquivos, setArquivos] = useState([]);
  const [dadosNeg, setDadosNeg] = useState({ transportadora: '', cidade: '', uf: '', canal: 'B2C', cnpj: '' });
  const [dadosVal, setDadosVal] = useState({ transportadoraId: '', transportadoraNome: '', origem: '', fisicas: [], negociacoes: [] });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const { gravando, toggleMic, pararMic, disponivel: micDisponivel } = useMicrofone(setTexto);
  const ehFormatarTabela = categoria === 'FORMATAR_TABELA';
  const ehValidarTabela = categoria === 'VALIDAR_TABELA';
  const cat = CATEGORIAS_PERGUNTA.find((c) => c.chave === categoria);
  const dica = cat?.dicaReferencia || '';
  const placeholders = {
    FORMATAR_TABELA: 'Ex.: Formatar a tabela anexa no modelo Verum/AMD, vigência a partir de 01/01. Incluir observações sobre taxas extras se houver.',
    ANALISE: 'Ex.: Comparar o custo das transportadoras do anexo com o realizado de outubro por UF.',
  };

  // Pré-preenche referência a partir dos campos estruturados
  useEffect(() => {
    if (!ehFormatarTabela) return;
    const partes = [dadosNeg.transportadora, dadosNeg.cidade && dadosNeg.uf ? `${dadosNeg.cidade}/${dadosNeg.uf}` : dadosNeg.cidade, dadosNeg.canal].filter(Boolean);
    if (partes.length) setReferencia(partes.join(' — '));
  }, [ehFormatarTabela, dadosNeg.transportadora, dadosNeg.cidade, dadosNeg.uf, dadosNeg.canal]);

  useEffect(() => {
    if (!ehValidarTabela) return;
    const partes = [dadosVal.transportadoraNome, dadosVal.origem].filter(Boolean);
    if (partes.length) setReferencia(partes.join(' — '));
  }, [ehValidarTabela, dadosVal.transportadoraNome, dadosVal.origem]);

  const enviar = async (e) => {
    e.preventDefault();
    pararMic();
    setSalvando(true);
    setErro('');
    try {
      if (cat?.pedeAnexo && !arquivos.length) throw new Error('Anexe a tabela que deve ser formatada.');
      if (ehFormatarTabela) {
        if (!dadosNeg.transportadora.trim()) throw new Error('Informe a transportadora.');
        if (!dadosNeg.cidade.trim()) throw new Error('Informe a cidade de origem.');
      }
      if (ehValidarTabela) {
        if (!dadosVal.transportadoraId) throw new Error('Selecione a transportadora.');
        if (!dadosVal.origem) throw new Error('Selecione a origem.');
        if (!dadosVal.fisicas?.length) throw new Error('Não há tabela física cadastrada para esta origem. Anexe o original em Ferramentas > Transportadoras antes de validar.');
      }
      const nova = await criarPergunta({
        sessao, categoria, referencia, pergunta: texto, arquivos, atendente,
        dadosNegociacao: ehFormatarTabela ? dadosNeg : null,
        dadosValidacao: ehValidarTabela ? dadosVal : null,
      });
      setTexto('');
      setReferencia('');
      setArquivos([]);
      setDadosNeg({ transportadora: '', cidade: '', uf: '', canal: 'B2C', cnpj: '' });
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
      {ehFormatarTabela && <CamposNegociacao dados={dadosNeg} onChange={setDadosNeg} />}
      {ehValidarTabela && <CamposValidarTabela dados={dadosVal} onChange={setDadosVal} />}
      {SUGESTOES_PERGUNTA[categoria]?.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {SUGESTOES_PERGUNTA[categoria].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setTexto(s)}
              style={{ fontSize: 11, padding: '3px 10px', borderRadius: 20, border: '1px solid var(--border)', background: texto === s ? 'var(--accent, #3182ce)' : 'var(--surface)', color: texto === s ? '#fff' : 'var(--fg)', cursor: 'pointer', lineHeight: 1.4 }}
            >
              {s.length > 60 ? `${s.slice(0, 58)}…` : s}
            </button>
          ))}
        </div>
      )}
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
          {ehFormatarTabela
            ? 'Uma negociação em rascunho é criada assim que você enviar. A IA formata e cadastra as rotas/fretes nela.'
            : ehValidarTabela
              ? 'A IA consulta o cadastro no banco e compara com a tabela original. Selecione transportadora e origem acima.'
              : 'A IA passa de hora em hora, consulta os dados e responde aqui — com arquivos, quando for o caso (ex.: tabela pronta no modelo).'}
        </span>
        <button type="submit" className="btn-primary" disabled={salvando || (!ehValidarTabela && texto.trim().length < 10)}>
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
