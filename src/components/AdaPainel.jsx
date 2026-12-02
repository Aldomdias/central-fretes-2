import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AdaAvatar from './AdaAvatar';
import { estadoAda, eventosAda } from '../utils/adaEventos';

const CHAVE = 'ada_baloes_dispensados';
const CHAVE_GUARDADA = 'ada_guardada';
const ler = (chave, padrao) => { try { return JSON.parse(window.localStorage.getItem(chave)) ?? padrao; } catch { return padrao; } };
const gravar = (chave, valor) => { try { window.localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* sem storage */ } };
const APRESENTACAO = 'Oi, eu sou a ADA. Escolha ADA em “Quem atende” para dúvidas de fatura e CT-e.';
const VELOCIDADE = 70; // px por segundo
const MARGEM = 12;

const sortear = (min, max) => min + Math.random() * Math.max(0, max - min);
const semMovimento = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const digitando = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');

// ADA solta na tela: anda, voa baixo, para e olha em volta. Da para arrastar, clicar e guardar.
// Os avisos do balao continuam vindo so do que esta gravado nas perguntas.
export default function AdaPainel({ perguntas, onAbrir }) {
  const [dispensados, setDispensados] = useState(() => ler(CHAVE, []));
  const [guardada, setGuardada] = useState(() => ler(CHAVE_GUARDADA, false) === true);
  const [falando, setFalando] = useState(false); // apresentacao, ao clicar sem aviso
  const { estado, balao } = useMemo(() => estadoAda(eventosAda(perguntas), new Set(dispensados)), [perguntas, dispensados]);
  const tamanho = window.innerWidth < 800 ? 64 : 92;
  const altura = tamanho * 1.25;
  // Direita (computador) ou rodape (celular) reservados para os botoes flutuantes do sistema.
  const limites = useCallback(() => ({ x: Math.max(MARGEM, window.innerWidth - tamanho - (window.innerWidth < 800 ? MARGEM : 350)), y: Math.max(MARGEM, window.innerHeight - altura - (window.innerWidth < 800 ? 150 : MARGEM)) }), [tamanho, altura]);
  const [pos, setPos] = useState(() => { const l = limites(); return { x: l.x, y: l.y, ms: 0, acao: 'parada', lado: -1 }; });
  const ref = useRef(null);
  const arraste = useRef(null);
  const parar = useRef(false); // mouse em cima ou arrastando

  // Congela onde esta (no meio de uma caminhada a posicao real e a do elemento).
  const congelar = useCallback(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos((p) => ({ ...p, x: r.left, y: r.top, ms: 0, acao: 'parada' }));
  }, []);

  useEffect(() => {
    if (guardada) return undefined;
    let espera;
    const proximo = () => {
      let pausa = sortear(2500, 6000);
      if (!parar.current && !document.hidden && !digitando() && !semMovimento()) {
        const l = limites();
        const r = ref.current?.getBoundingClientRect();
        const de = { x: r?.left ?? l.x, y: r?.top ?? l.y };
        const noAr = de.y < l.y - 4;
        const sorte = Math.random();
        if (estado === 'resposta' && balao && !noAr) {
          setPos((p) => ({ ...p, x: de.x, y: de.y, ms: 0, acao: 'parada' })); // fica para mostrar o aviso
        } else if (!noAr && estado !== 'processando' && sorte < 0.2) {
          setPos((p) => ({ ...p, acao: 'pulo' }));
          pausa = 1400;
        } else if (!noAr && estado !== 'processando' && sorte < 0.35) {
          setPos((p) => ({ ...p, acao: 'olha' }));
          pausa = 3000;
        } else {
          // No ar, o proximo passo e sempre pousar. Voo fica nas laterais, para nao tapar o meio da tela.
          const voar = !noAr && sorte > 0.8;
          const x = voar ? (de.x > l.x / 2 ? sortear(l.x * 0.88, l.x) : sortear(MARGEM, l.x * 0.12)) : sortear(Math.max(MARGEM, de.x - 420), Math.min(l.x, de.x + 420));
          const y = voar ? l.y - sortear(80, l.y * 0.45) : l.y;
          const ms = Math.max(600, (Math.hypot(x - de.x, y - de.y) / (voar || noAr ? VELOCIDADE * 1.6 : VELOCIDADE)) * 1000);
          setPos({ x, y, ms, acao: voar || noAr ? 'voando' : 'andando', lado: x >= de.x ? 1 : -1 });
          pausa = ms + sortear(800, 3500);
          setTimeout(() => setPos((p) => (p.x === x && p.y === y && p.ms === ms ? { ...p, ms: 0, acao: voar ? 'voando' : 'parada' } : p)), ms);
        }
      }
      espera = setTimeout(proximo, pausa);
    };
    espera = setTimeout(proximo, 1200);
    const ajustar = () => { const l = limites(); setPos((p) => ({ ...p, x: Math.min(p.x, l.x), y: l.y, ms: 0, acao: 'parada' })); };
    window.addEventListener('resize', ajustar);
    return () => { clearTimeout(espera); window.removeEventListener('resize', ajustar); };
  }, [guardada, estado, balao, limites]);

  const dispensar = () => {
    if (!balao) { setFalando(false); return; }
    const novo = [...dispensados, balao.id].slice(-200);
    setDispensados(novo);
    gravar(CHAVE, novo);
  };
  const guardar = (v) => {
    const l = limites();
    setGuardada(v);
    gravar(CHAVE_GUARDADA, v);
    setPos({ x: l.x, y: l.y, ms: 0, acao: 'parada', lado: -1 });
  };
  const aoClicar = () => { if (balao) onAbrir(balao.perguntaId); else setFalando((v) => !v); };

  const pegar = (e) => {
    if (e.button) return;
    const r = ref.current.getBoundingClientRect();
    arraste.current = { dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, moveu: false };
    parar.current = true;
    congelar();
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const mover = (e) => {
    const a = arraste.current;
    if (!a) return;
    if (!a.moveu && Math.hypot(e.clientX - a.x0, e.clientY - a.y0) < 6) return;
    a.moveu = true;
    const l = limites();
    setPos((p) => ({ ...p, x: Math.min(l.x, Math.max(MARGEM, e.clientX - a.dx)), y: Math.min(l.y, Math.max(MARGEM, e.clientY - a.dy)), ms: 0, acao: 'segura' }));
  };
  const soltar = () => {
    const a = arraste.current;
    if (!a) return;
    if (a.moveu) setPos((p) => ({ ...p, y: limites().y, ms: 450, acao: 'caindo' }));
    parar.current = false;
    setTimeout(() => { arraste.current = null; }, 0); // o clique que segue o arraste nao abre nada
  };

  if (guardada) {
    return createPortal(<button type="button" className="btn-secondary ada-chamar" onClick={() => guardar(false)}>Chamar a ADA</button>, document.body);
  }
  const texto = balao?.texto || (falando ? APRESENTACAO : '');
  const aDireita = pos.x < window.innerWidth / 2;
  return createPortal(
    <div
      ref={ref}
      className={`ada-solta ada-acao-${pos.acao} ${pos.lado > 0 ? 'ada-lado-dir' : 'ada-lado-esq'}`}
      style={{ width: tamanho, height: altura, transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`, transitionDuration: `${pos.ms}ms`, transitionTimingFunction: pos.acao === 'caindo' ? 'cubic-bezier(.5,0,.9,.6)' : 'linear' }}
      onPointerEnter={() => { parar.current = true; if (!arraste.current) congelar(); }}
      onPointerLeave={() => { if (!arraste.current) parar.current = false; }}
    >
      <button
        type="button"
        className="ada-corpo"
        onPointerDown={pegar}
        onPointerMove={mover}
        onPointerUp={soltar}
        onPointerCancel={soltar}
        onClick={() => { if (!arraste.current?.moveu) aoClicar(); }}
        aria-label={balao ? `ADA: ${balao.texto} Abrir.` : 'ADA: falar com a assistente'}
      >
        <AdaAvatar estado={estado} tamanho={tamanho} />
      </button>
      <button type="button" className="ada-guardar" onClick={() => guardar(true)} aria-label="Guardar a ADA" title="Guardar a ADA">–</button>
      <div aria-live="polite">
        {texto && (
          <div className={`ada-balao ${aDireita ? 'ada-balao-dir' : 'ada-balao-esq'}`}>
            {balao
              ? <button type="button" className="ada-balao-abrir" onClick={() => onAbrir(balao.perguntaId)}>{texto}</button>
              : <span>{texto}</span>}
            <button type="button" className="ada-balao-fechar" onClick={dispensar} aria-label="Dispensar aviso">✕</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
