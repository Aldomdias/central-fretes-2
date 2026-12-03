import { useState, useEffect } from 'react';
import AdaAvatar from './AdaAvatar';

const CHAVE_SESSION = 'ada_boas_vindas_visto';

function saudacao() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'Bom dia!';
  if (h >= 12 && h < 18) return 'Boa tarde!';
  return 'Boa noite!';
}

export default function AdaBoasVindas() {
  const [visivel, setVisivel] = useState(false);
  const [saindo, setSaindo] = useState(false);
  const [estado, setEstado] = useState('ocioso');

  useEffect(() => {
    if (sessionStorage.getItem(CHAVE_SESSION)) return;
    sessionStorage.setItem(CHAVE_SESSION, '1');
    const t1 = setTimeout(() => setVisivel(true), 200);
    const t2 = setTimeout(() => setEstado('resposta'), 800);
    const t3 = setTimeout(() => { setSaindo(true); }, 4200);
    const t4 = setTimeout(() => setVisivel(false), 4900);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4); };
  }, []);

  const fechar = () => {
    setSaindo(true);
    setTimeout(() => setVisivel(false), 700);
  };

  if (!visivel) return null;

  return (
    <div
      className={'ada-boas-vindas-overlay' + (saindo ? ' saindo' : '')}
      onClick={fechar}
      aria-label="Boas-vindas da ADA"
      role="dialog"
    >
      <style>{`
        @keyframes caminhao-passa {
          0%   { transform: translateX(-160px); }
          100% { transform: translateX(calc(100vw + 160px)); }
        }
        @keyframes bv-fade-in {
          from { opacity: 0; transform: scale(0.88); }
          to   { opacity: 1; transform: scale(1); }
        }
        @keyframes bv-pulse {
          0%,100% { opacity:1; } 50% { opacity: 0.7; }
        }
        .ada-boas-vindas-overlay {
          position: fixed; inset: 0; z-index: 9999;
          background: rgba(8, 15, 28, 0.88);
          display: flex; flex-direction: column;
          align-items: center; justify-content: center;
          cursor: pointer;
          animation: bv-fade-in 0.5s ease both;
          backdrop-filter: blur(4px);
        }
        .ada-boas-vindas-overlay.saindo {
          opacity: 0;
          transition: opacity 0.7s ease;
        }
        .bv-conteudo {
          display: flex; flex-direction: column; align-items: center; gap: 24px;
          animation: bv-fade-in 0.6s ease 0.1s both;
          pointer-events: none;
        }
        .bv-saudacao {
          font-size: clamp(2rem, 5vw, 3.2rem);
          font-weight: 700; color: #fff;
          letter-spacing: -0.5px;
          text-shadow: 0 2px 24px rgba(56,169,255,0.4);
        }
        .bv-nome {
          font-size: clamp(1rem, 2.5vw, 1.4rem);
          color: rgba(255,255,255,0.72);
          letter-spacing: 0.3px;
          text-align: center;
          line-height: 1.5;
        }
        .bv-nome strong { color: #38a9ff; font-weight: 600; }
        .bv-dica {
          font-size: 0.82rem; color: rgba(255,255,255,0.3);
          animation: bv-pulse 2s ease-in-out infinite;
          margin-top: -8px;
        }
        .bv-estrada {
          position: fixed; bottom: 0; left: 0; right: 0;
          height: 56px; overflow: hidden; pointer-events: none;
        }
        .bv-pista {
          position: absolute; bottom: 0; left: 0; right: 0;
          height: 32px; background: #1a2436;
          border-top: 3px solid #d3212c;
        }
        .bv-linha {
          position: absolute; bottom: 12px; left: -80px; right: -80px; height: 4px;
          background: repeating-linear-gradient(to right, #fff 0, #fff 40px, transparent 40px, transparent 80px);
          opacity: 0.15;
        }
        .bv-caminhao {
          position: absolute; bottom: 0;
          animation: caminhao-passa 2.8s ease-in-out 0.6s both;
          font-size: 0; line-height: 0;
        }
      `}</style>

      <div className="bv-conteudo">
        <AdaAvatar estado={estado} tamanho={200} />
        <div className="bv-saudacao">{saudacao()}</div>
        <div className="bv-nome">
          Meu nome é <strong>ADA</strong><br />
          Assistente Digital AMD Log
        </div>
        <div className="bv-dica">Clique para continuar</div>
      </div>

      <div className="bv-estrada">
        <div className="bv-pista" />
        <div className="bv-linha" />
        <div className="bv-caminhao">
          <svg viewBox="0 0 148 56" width="148" height="56" xmlns="http://www.w3.org/2000/svg">
            {/* carreta */}
            <rect x="2" y="12" width="90" height="36" rx="4" fill="#1e3a5f" stroke="#2a5080" strokeWidth="1.5"/>
            <rect x="4" y="14" width="86" height="8" rx="2" fill="#38a9ff" opacity="0.15"/>
            <text x="47" y="34" fontSize="8" fill="rgba(255,255,255,0.5)" textAnchor="middle" fontFamily="sans-serif" fontWeight="bold">AMD LOG</text>
            {/* cabine */}
            <rect x="92" y="20" width="52" height="28" rx="5" fill="#d3212c"/>
            <rect x="96" y="22" width="22" height="16" rx="3" fill="#93d2ff" opacity="0.7"/>
            <rect x="120" y="24" width="20" height="12" rx="2" fill="#93d2ff" opacity="0.4"/>
            {/* para-choque */}
            <rect x="140" y="38" width="6" height="6" rx="1" fill="#888"/>
            {/* faróis */}
            <circle cx="143" cy="30" r="3" fill="#ffe066" opacity="0.9"/>
            {/* rodas */}
            <circle cx="20" cy="48" r="8" fill="#111" stroke="#555" strokeWidth="2"/>
            <circle cx="20" cy="48" r="4" fill="#333"/>
            <circle cx="60" cy="48" r="8" fill="#111" stroke="#555" strokeWidth="2"/>
            <circle cx="60" cy="48" r="4" fill="#333"/>
            <circle cx="108" cy="48" r="8" fill="#111" stroke="#555" strokeWidth="2"/>
            <circle cx="108" cy="48" r="4" fill="#333"/>
            <circle cx="130" cy="48" r="8" fill="#111" stroke="#555" strokeWidth="2"/>
            <circle cx="130" cy="48" r="4" fill="#333"/>
          </svg>
        </div>
      </div>
    </div>
  );
}
