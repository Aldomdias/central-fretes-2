import { useId } from 'react';
import logoAmd from '../assets/amd-log.png';
import './ada-avatar.css';

export const ESTADOS_ADA = {
  ocioso: 'ADA disponível',
  processando: 'ADA processando',
  resposta: 'ADA respondeu',
  erro: 'ADA com erro',
};

// Versões comemorativas disponíveis. Adicionar novos períodos aqui.
export const VERSOES_ADA = ['padrao', 'natal', 'neve'];

function versaoSazonal() {
  const mes = new Date().getMonth(); // 0=Jan, 11=Dez
  const dia = new Date().getDate();
  if (mes === 11) return (dia >= 15 && dia <= 25) ? 'neve' : 'natal';
  return 'padrao';
}

const FLOCOS_NEVE = [
  { x: 22,  y: 8,  r: 5, cls: 'ada-floco-1' },
  { x: 170, y: 15, r: 7, cls: 'ada-floco-2' },
  { x: 60,  y: 5,  r: 4, cls: 'ada-floco-3' },
  { x: 148, y: 10, r: 6, cls: 'ada-floco-4' },
  { x: 10,  y: 20, r: 5, cls: 'ada-floco-5' },
  { x: 185, y: 5,  r: 4, cls: 'ada-floco-6' },
];

// Avatar da ADA (SVG + CSS, sem biblioteca).
// Estados: ocioso (pisca e respira), processando (olhos varrem e antena pulsa),
// resposta (acena), erro (olhos em X e balança).
// versao: 'padrao' | 'natal' | 'neve' — omitir = auto-detecção pelo mês.
export default function AdaAvatar({ estado = 'ocioso', tamanho = 120, versao: versaoProp }) {
  const id = useId().replace(/:/g, '');
  const atual = ESTADOS_ADA[estado] ? estado : 'ocioso';
  const versao = versaoProp ?? versaoSazonal();
  const temNatal = versao === 'natal' || versao === 'neve';

  return (
    <svg
      className={`ada-avatar ada-${atual} ada-versao-${versao}`}
      viewBox="0 0 200 250"
      width={tamanho}
      height={tamanho * 1.25}
      role="img"
      aria-label={ESTADOS_ADA[atual]}
    >
      <defs>
        <linearGradient id={`corpo${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#dfe5ee" />
        </linearGradient>
        <radialGradient id={`rosto${id}`} cx="0.5" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#24324a" />
          <stop offset="1" stopColor="#0b1220" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy="245" rx="46" ry="5" fill="#0b1220" opacity="0.16" className="ada-sombra" />
      <g className="ada-flutua">
        {[['esq', 70], ['dir', 106]].map(([lado, x]) => (
          <g key={lado} className={`ada-perna ada-perna-${lado}`}>
            <rect x={x} y="196" width="24" height="40" rx="10" fill={`url(#corpo${id})`} stroke="#c3ccd9" strokeWidth="2" />
            <rect x={x - 4} y="230" width="32" height="14" rx="7" fill="#d3212c" />
            <path className="ada-jato" d={`M${x + 4} 244 L${x + 12} 272 L${x + 20} 244 Z`} fill="#38a9ff" />
          </g>
        ))}
        <g className="ada-braco-esq">
          <rect x="28" y="132" width="22" height="54" rx="11" fill={`url(#corpo${id})`} stroke="#c3ccd9" strokeWidth="2" />
          <circle cx="39" cy="184" r="10" fill="#d3212c" />
        </g>
        <g className="ada-braco-dir">
          <rect x="150" y="132" width="22" height="54" rx="11" fill={`url(#corpo${id})`} stroke="#c3ccd9" strokeWidth="2" />
          <circle cx="161" cy="184" r="10" fill="#d3212c" />
        </g>
        <path d="M56 140 Q56 120 78 120 H122 Q144 120 144 140 V176 Q144 212 100 212 Q56 212 56 176 Z" fill={`url(#corpo${id})`} stroke="#c3ccd9" strokeWidth="2" />
        <path d="M62 192 Q100 206 138 192" fill="none" stroke="#d3212c" strokeWidth="4" strokeLinecap="round" />
        {temNatal && (
          <g className="ada-luzes-natal" aria-hidden="true">
            {/* fios */}
            <line x1="72"  y1="194" x2="72"  y2="198" stroke="#888" strokeWidth="1"/>
            <line x1="84"  y1="196" x2="84"  y2="200" stroke="#888" strokeWidth="1"/>
            <line x1="100" y1="197" x2="100" y2="202" stroke="#888" strokeWidth="1"/>
            <line x1="116" y1="196" x2="116" y2="200" stroke="#888" strokeWidth="1"/>
            <line x1="128" y1="194" x2="128" y2="198" stroke="#888" strokeWidth="1"/>
            {/* lâmpadas — nth-child conta só dentro deste grupo */}
            <g className="ada-luzes-lampadas">
              <circle cx="72"  cy="202" r="4" fill="#22c55e"/>
              <circle cx="84"  cy="204" r="4" fill="#fbbf24"/>
              <circle cx="100" cy="206" r="4" fill="#38a9ff"/>
              <circle cx="116" cy="204" r="4" fill="#22c55e"/>
              <circle cx="128" cy="202" r="4" fill="#d3212c"/>
            </g>
          </g>
        )}
        <rect x="68" y="140" width="64" height="40" rx="10" fill="#ffffff" stroke="#e3e8ef" />
        <image href={logoAmd} x="71" y="143" width="58" height="34" preserveAspectRatio="xMidYMid meet" />
        <g className="ada-cabeca">
          <g className="ada-antena-g">
            <line x1="100" y1="22" x2="100" y2="10" stroke="#c3ccd9" strokeWidth="4" strokeLinecap="round" />
            <circle className="ada-antena" cx="100" cy="8" r="6" fill="#d3212c" />
          </g>
          <rect x="26" y="56" width="16" height="34" rx="8" fill="#d3212c" />
          <rect x="158" y="56" width="16" height="34" rx="8" fill="#d3212c" />
          <rect x="34" y="20" width="132" height="102" rx="48" fill={`url(#corpo${id})`} stroke="#c3ccd9" strokeWidth="2" />
          <rect x="48" y="38" width="104" height="68" rx="32" fill={`url(#rosto${id})`} />
          <g className="ada-rosto">
            <g className="ada-olhos">
              <ellipse className="ada-olho" cx="80" cy="68" rx="9" ry="13" />
              <ellipse className="ada-olho" cx="120" cy="68" rx="9" ry="13" />
            </g>
            <g className="ada-olhos-erro">
              <path d="M72 62 l16 12 M88 62 l-16 12 M112 62 l16 12 M128 62 l-16 12" />
            </g>
            <path className="ada-boca ada-boca-normal" d="M90 90 Q100 96 110 90" />
            <path className="ada-boca ada-boca-feliz" d="M86 87 Q100 102 114 87" />
            <path className="ada-boca ada-boca-erro" d="M90 95 Q100 88 110 95" />
            <g className="ada-pontos">
              <circle cx="90" cy="92" r="3" /><circle cx="100" cy="92" r="3" /><circle cx="110" cy="92" r="3" />
            </g>
          </g>
          {/* Chapéu de Papai Noel — renderizado por cima da cabeça */}
          {temNatal && (
            <g className="ada-chapeu-natal" aria-hidden="true">
              {/* cone vermelho com ponta inclinada para a direita */}
              <polygon points="62,38 138,38 116,-14" fill="#cc1111"/>
              {/* franja branca */}
              <ellipse cx="100" cy="38" rx="42" ry="8.5" fill="white" opacity="0.96"/>
              {/* pompom */}
              <circle cx="116" cy="-14" r="10" fill="white"/>
              {/* reflexo do pompom */}
              <circle cx="113" cy="-17" r="4" fill="white" opacity="0.4"/>
            </g>
          )}
        </g>
      </g>
      {/* Flocos de neve — fora de ada-flutua para cair independentemente */}
      {versao === 'neve' && (
        <g className="ada-neve-flocos" aria-hidden="true">
          {FLOCOS_NEVE.map(({ x, y, r, cls }) => (
            <g key={cls} transform={`translate(${x},${y})`}>
              <g className={`ada-floco ${cls}`}>
                <line x1={r * -1} y1={0} x2={r} y2={0} stroke="#c8e0f4" strokeWidth="1.5" strokeLinecap="round"/>
                <line x1={r * -0.5} y1={r * -0.866} x2={r * 0.5} y2={r * 0.866} stroke="#c8e0f4" strokeWidth="1.5" strokeLinecap="round"/>
                <line x1={r * -0.5} y1={r * 0.866} x2={r * 0.5} y2={r * -0.866} stroke="#c8e0f4" strokeWidth="1.5" strokeLinecap="round"/>
              </g>
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}
