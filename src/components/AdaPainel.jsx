import { useMemo, useState } from 'react';
import AdaAvatar from './AdaAvatar';
import { estadoAda, eventosAda } from '../utils/adaEventos';

const CHAVE = 'ada_baloes_dispensados';
const lerDispensados = () => { try { return JSON.parse(window.localStorage.getItem(CHAVE) || '[]'); } catch { return []; } };

// Avatar + balao com o que aconteceu de verdade nas perguntas atendidas pela ADA.
export default function AdaPainel({ perguntas, onAbrir }) {
  const [dispensados, setDispensados] = useState(lerDispensados);
  const { estado, balao } = useMemo(() => estadoAda(eventosAda(perguntas), new Set(dispensados)), [perguntas, dispensados]);

  const dispensar = () => {
    const novo = [...dispensados, balao.id].slice(-200);
    setDispensados(novo);
    try { window.localStorage.setItem(CHAVE, JSON.stringify(novo)); } catch { /* sem storage */ }
  };

  return (
    <div className="panel-card ada-painel">
      <AdaAvatar estado={estado} tamanho={110} />
      <div className="ada-painel-texto">
        <div>
          <strong>ADA · Assistente Digital AMD</strong>
          <div style={{ color: 'var(--muted)' }}>IA local, sem custo por pergunta. Escolha ADA em “Quem atende” para dúvidas de fatura e CT-e.</div>
        </div>
        <div aria-live="polite">
          {balao && (
            <div className="ada-balao">
              <button type="button" className="ada-balao-abrir" onClick={() => onAbrir(balao.perguntaId)}>{balao.texto}</button>
              <button type="button" className="ada-balao-fechar" onClick={dispensar} aria-label="Dispensar aviso">✕</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
