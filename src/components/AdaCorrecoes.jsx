import { useCallback, useEffect, useState } from 'react';
import { avaliarResposta, decidirCorrecaoAda, listarLicoesAda, listarReferenciasAda } from '../services/iaPerguntasService';
import { correcoesPendentes, EM_CURSO } from '../utils/adaCorrecoes';

const ROTULO = { PENDENTE: 'aguardando a gestão', APROVADA: 'aprovada', RECUSADA: 'recusada' };
const caixa = { fontSize: 12, marginTop: 6, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', color: 'var(--muted)' };

// Situacao da correcao na conversa e, para a gestao, a decisao.
export function CorrecaoMensagem({ pergunta, mensagem, indice, sessao, ocupado, executar }) {
  const c = mensagem.correcao;
  if (!c) return null;
  const decidir = (estado, alcance) => executar(() => decidirCorrecaoAda({ pergunta, indice, em: mensagem.em, sessao, estado, alcance }));
  const podeDecidir = sessao?.perfil === 'GESTAO' && !EM_CURSO.includes(pergunta.status);
  const botao = (rotulo, estado, alcance) => <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => decidir(estado, alcance)}>{rotulo}</button>;
  return (
    <div style={caixa}>
      <span>
        <strong>Correção para a ADA:</strong> {ROTULO[c.estado] || c.estado}
        {c.estado === 'APROVADA' ? ` (${c.alcance === 'TRANSPORTADORA' ? `só ${c.transportadora}` : 'todas as transportadoras'}, por ${c.decidido_por})` : ''}
      </span>
      {podeDecidir && c.estado !== 'APROVADA' && c.transportadora && botao(`Aprovar só para ${c.transportadora}`, 'APROVADA', 'TRANSPORTADORA')}
      {podeDecidir && c.estado !== 'APROVADA' && botao('Aprovar para todas', 'APROVADA', 'GERAL')}
      {podeDecidir && c.estado !== 'RECUSADA' && botao(c.estado === 'APROVADA' ? 'Desfazer' : 'Recusar', 'RECUSADA')}
    </div>
  );
}

// O que a ADA ja aprendeu (so gestao), com opcao de desfazer.
export function LicoesAda({ sessao, versao, onMudou, onAbrir }) {
  const pendentes = correcoesPendentes(versao);
  const [aberto, setAberto] = useState(false);
  const [licoes, setLicoes] = useState([]);
  const [referencias, setReferencias] = useState([]);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const carregar = useCallback(() => Promise.all([listarLicoesAda(), listarReferenciasAda()]).then(([l, r]) => { setLicoes(l); setReferencias(r); setErro(''); }).catch((e) => setErro(e.message)), []);
  useEffect(() => { if (aberto) carregar(); }, [aberto, versao, carregar]);
  const agir = async (acao) => {
    setOcupado(true);
    try {
      await acao();
      await carregar();
      onMudou?.();
    } catch (e) { setErro(e.message); } finally { setOcupado(false); }
  };
  const desfazer = (l) => agir(() => decidirCorrecaoAda({ pergunta: l.pergunta, indice: l.indice, em: l.pergunta.mensagens[l.indice].em, sessao, estado: 'RECUSADA' }));
  const retirar = (r) => agir(() => avaliarResposta({ pergunta: r, util: false }));
  const dia = (v) => v.split('-').reverse().join('/');
  const duvidosas = referencias.filter((r) => r.duvidosa).length;
  return (
    <div className="panel-card" style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="panel-title" style={{ margin: 0 }}>O que a ADA aprendeu</div>
        <button type="button" className="btn-secondary" onClick={() => setAberto((v) => !v)}>{aberto ? 'Ocultar' : 'Ver o que ela aprendeu'}</button>
      </div>
      {pendentes.length > 0 && (
        <div style={caixa}>
          <strong>Correções aguardando aprovação:</strong>
          {pendentes.map((p) => <button type="button" key={p.id} className="btn-secondary" onClick={() => onAbrir(p.id)}>#{p.numero}</button>)}
        </div>
      )}
      {erro && <div style={{ color: '#c53030', fontSize: 13 }}>{erro}</div>}
      {aberto && (
        <>
          <strong style={{ fontSize: 13 }}>Respostas de referência ({referencias.length})</strong>
          <div style={caixa}>
            Respostas que a ADA pode citar em perguntas parecidas. Retirar muda a avaliação para “Não”; dá para voltar na própria pergunta.
            {duvidosas > 0 && <span style={{ color: '#c05621' }}>⚠ {duvidosas} com “Sim” ficaram para a equipe: confira se resolveram.</span>}
          </div>
          {!erro && !referencias.length && <div style={{ fontSize: 13 }}>Nenhuma resposta de referência.</div>}
          <div style={{ display: 'grid', gap: 8, maxHeight: 360, overflow: 'auto' }}>
            {referencias.map((r) => (
              <div key={r.id} style={{ borderTop: '1px solid var(--border)', paddingTop: 8, fontSize: 13 }}>
                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.pergunta}</div>
                <div style={caixa}>
                  <button type="button" className="btn-link" onClick={() => onAbrir(r.id)}>#{r.numero}</button>
                  <span>{r.autor} · {r.em ? dia(r.em) : '-'} · motivo: {r.motivo}</span>
                  {r.duvidosa && <span style={{ color: '#c05621' }}>⚠ com “Sim”, mas ficou para a equipe</span>}
                  <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => retirar(r)} aria-label={`Retirar a resposta ${r.numero}`}>Retirar</button>
                </div>
              </div>
            ))}
          </div>
          <strong style={{ fontSize: 13 }}>Correções aprovadas ({licoes.length})</strong>
          {!erro && !licoes.length && <div style={{ fontSize: 13 }}>Nenhuma correção aprovada ainda.</div>}
        </>
      )}
      {aberto && licoes.map((l) => (
        <div key={`${l.pergunta.id}-${l.indice}`} style={{ borderTop: '1px solid var(--border)', paddingTop: 8, fontSize: 13 }}>
          <div style={{ whiteSpace: 'pre-wrap' }}>{l.texto}</div>
          <div style={caixa}>
            <span>#{l.numero} · {l.autor || '-'} · aprovada por {l.aprovador || '-'} em {l.em.split('-').reverse().join('/')} · {l.transportadora || 'todas as transportadoras'}</span>
            <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => desfazer(l)}>Desfazer</button>
          </div>
        </div>
      ))}
    </div>
  );
}
