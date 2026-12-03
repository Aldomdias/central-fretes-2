import { useEffect, useState } from 'react';

const CHAVE = 'atalhos-flutuantes-minimizados';

// Botão que esconde/mostra os atalhos flutuantes (Abrir chamado, CT-e, IBGE).
// Os atalhos de teclado (Alt+C, Alt+I) continuam funcionando mesmo minimizado.
export default function AtalhosFlutuantesToggle() {
  const [minimizado, setMinimizado] = useState(() => {
    try { return localStorage.getItem(CHAVE) === '1'; } catch { return false; }
  });

  useEffect(() => {
    document.body.classList.toggle('atalhos-minimizados', minimizado);
    try { localStorage.setItem(CHAVE, minimizado ? '1' : '0'); } catch { /* ignora */ }
  }, [minimizado]);

  return (
    <button
      type="button"
      onClick={() => setMinimizado((v) => !v)}
      title={minimizado ? 'Mostrar atalhos (Chamado, CT-e, IBGE)' : 'Minimizar atalhos (Alt+C e Alt+I continuam funcionando)'}
      aria-label={minimizado ? 'Mostrar atalhos' : 'Minimizar atalhos'}
      style={{
        position: 'fixed', right: 16, bottom: 18, zIndex: 9998, width: 30, height: 30, borderRadius: 999,
        cursor: 'pointer', border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a',
        boxShadow: '0 2px 8px rgba(0,0,0,.2)', fontWeight: 700, fontSize: 14, lineHeight: 1, padding: 0,
        opacity: minimizado ? 0.7 : 1,
      }}
    >
      {minimizado ? '‹' : '›'}
    </button>
  );
}
