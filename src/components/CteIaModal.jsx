import { useEffect, useRef, useState } from 'react';
import { carregarSessao } from '../utils/authLocal';
import { criarPergunta, listarPerguntas, STATUS_PERGUNTA } from '../services/iaPerguntasService';

const dataHoraRelativa = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const agora = Date.now();
  const diff = Math.round((agora - d.getTime()) / 60000);
  if (diff < 2) return 'agora mesmo';
  if (diff < 60) return `há ${diff} min`;
  const h = Math.round(diff / 60);
  if (h < 24) return `há ${h}h`;
  return d.toLocaleDateString('pt-BR');
};

function Selo({ status }) {
  const s = STATUS_PERGUNTA[status] || { label: status, cor: '#718096' };
  return (
    <span style={{ fontSize: 11, fontWeight: 600, color: s.cor, background: `${s.cor}18`, borderRadius: 4, padding: '2px 6px', whiteSpace: 'nowrap' }}>
      {s.label}
    </span>
  );
}

export default function CteIaModal({ aberto, onFechar }) {
  const sessao = carregarSessao();
  const [texto, setTexto] = useState('');
  const [referencia, setReferencia] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [perguntas, setPerguntas] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const textareaRef = useRef(null);

  const carregar = () => {
    if (!sessao?.id) return;
    setCarregando(true);
    listarPerguntas({ sessao, todas: false, limite: 20 })
      .then((lista) => setPerguntas(lista.filter((p) => p.categoria === 'CTE')))
      .catch(() => {})
      .finally(() => setCarregando(false));
  };

  useEffect(() => {
    if (aberto) {
      carregar();
      setTimeout(() => textareaRef.current?.focus(), 50);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  const enviar = async (e) => {
    e.preventDefault();
    if (texto.trim().length < 10) return;
    setSalvando(true);
    setErro('');
    setConfirmacao('');
    try {
      await criarPergunta({ sessao, categoria: 'CTE', referencia, pergunta: texto, atendente: 'CLAUDE' });
      setTexto('');
      setReferencia('');
      setConfirmacao('Pedido enviado! Aguardando a IA — você será notificada quando houver resposta.');
      carregar();
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvando(false);
    }
  };

  if (!aberto) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{ position: 'fixed', inset: 0, zIndex: 1200, display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-end', padding: '16px 16px 0' }}
    >
      {/* overlay clicável fecha */}
      <div
        style={{ position: 'absolute', inset: 0, background: 'transparent' }}
        onClick={onFechar}
        aria-hidden="true"
      />
      <div
        style={{
          position: 'relative', zIndex: 1, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12,
          boxShadow: '0 8px 32px rgba(0,0,0,0.18)', width: 420, maxWidth: 'calc(100vw - 32px)',
          maxHeight: 'calc(100vh - 80px)', display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}
      >
        {/* cabeçalho */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Pedir à IA</div>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>Descreva o que precisa — a IA vai te responder aqui.</div>
          </div>
          <button type="button" onClick={onFechar} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 4, lineHeight: 1, fontSize: 18 }} aria-label="Fechar">✕</button>
        </div>

        {/* formulário */}
        <form onSubmit={enviar} style={{ padding: '12px 16px', display: 'grid', gap: 8, borderBottom: '1px solid var(--border)' }}>
          <label style={{ fontSize: 12, display: 'grid', gap: 4 }}>
            Referência (opcional)
            <input
              value={referencia}
              onChange={(e) => setReferencia(e.target.value)}
              placeholder="Ex.: chave ou número do CT-e, fatura..."
              style={{ fontSize: 13 }}
            />
          </label>
          <label style={{ fontSize: 12, display: 'grid', gap: 4 }}>
            Sua pergunta ou pedido
            <textarea
              ref={textareaRef}
              rows={4}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Ex.: Por que este CT-e não entrou na auditoria? / Preciso entender o cálculo do frete da chave 12345..."
              style={{ width: '100%', fontSize: 13, resize: 'vertical' }}
            />
          </label>
          {erro && <div style={{ color: '#c53030', fontSize: 12 }}>{erro}</div>}
          {confirmacao && <div style={{ color: '#2f855a', fontSize: 12 }}>{confirmacao}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn-primary" disabled={salvando || texto.trim().length < 10} style={{ fontSize: 13 }}>
              {salvando ? 'Enviando...' : 'Enviar pedido'}
            </button>
          </div>
        </form>

        {/* histórico */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px' }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 8 }}>
            Seus pedidos anteriores (CT-e)
          </div>
          {carregando && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Carregando...</div>}
          {!carregando && !perguntas.length && (
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Nenhum pedido ainda.</div>
          )}
          <div style={{ display: 'grid', gap: 6 }}>
            {perguntas.map((p) => (
              <div key={p.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', display: 'grid', gap: 3 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>#{p.numero}{p.referencia ? ` · ${p.referencia}` : ''} · {dataHoraRelativa(p.criado_em)}</span>
                  <Selo status={p.status} />
                </div>
                <div style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.pergunta}</div>
                {p.resposta && (
                  <div style={{ fontSize: 12, color: 'var(--muted)', borderTop: '1px solid var(--border)', paddingTop: 4, marginTop: 2 }}>
                    <strong>Resposta:</strong> {p.resposta.slice(0, 200)}{p.resposta.length > 200 ? '…' : ''}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
