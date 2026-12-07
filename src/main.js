import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { instalarTimersSegundoPlano } from "./utils/timersSegundoPlano";

instalarTimersSegundoPlano();

// Depois de uma nova versao no ar, uma aba antiga pede arquivos (chunks) que nao existem mais e a
// importacao dinamica falha ("Failed to fetch dynamically imported module"). O Vite avisa por este
// evento: recarrega a pagina UMA vez (por sessao) para pegar a versao nova.
window.addEventListener("vite:preloadError", (evento) => {
  try {
    if (sessionStorage.getItem("cf_recarregou_preload")) return;
    sessionStorage.setItem("cf_recarregou_preload", "1");
    evento.preventDefault();
    window.location.reload();
  } catch {
    /* sem sessionStorage: deixa o erro aparecer */
  }
});

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, info) {
    console.error('[App] erro fatal de renderizacao:', error, info?.componentStack || '');
  }
  render() {
    if (this.state.hasError) {
      return React.createElement(
        'div',
        { style: { padding: '32px', fontFamily: 'sans-serif', maxWidth: '600px', margin: '40px auto' } },
        React.createElement('h2', { style: { color: '#b91c1c', marginBottom: '12px' } }, 'Erro inesperado'),
        React.createElement('p', { style: { color: '#374151', marginBottom: '16px' } },
          'Ocorreu um erro ao renderizar a pagina. Recarregue para continuar.'),
        React.createElement('pre', {
          style: { background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '6px', padding: '12px', fontSize: '12px', color: '#b91c1c', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }
        }, this.state.error?.message || String(this.state.error || 'Erro desconhecido')),
        React.createElement('button', {
          onClick: () => window.location.reload(),
          style: { marginTop: '20px', padding: '10px 20px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '14px' }
        }, 'Recarregar pagina')
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);