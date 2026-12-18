import { useState } from 'react';
import {
  analisarDevolutivasAutomaticamente,
  gravarValidacaoAutomatica,
} from '../services/validacaoAutomaticaDevolutivasService';

const moeda = (valor) => Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const ROTULO_DECISAO = {
  ACEITO: { texto: 'Será aceito', cor: '#14733b' },
  PENDENTE: { texto: 'Continua pendente (diferença)', cor: '#c2410c' },
  COMPLEMENTAR: { texto: 'CT-e complementar', cor: '#92400e' },
  SEM_CALCULO: { texto: 'Sem cálculo', cor: '#9b1111' },
};

// Botao "Validar devolutivas automaticamente" (por fatura ou por transportadora).
// Fluxo em dois passos: analisa (nao grava), mostra a previa e so grava depois de confirmar.
export default function ValidacaoAutomaticaDevolutivas({ faturaId = '', transportadora = '', usuarioNome = '', rotulo = 'Validar devolutivas automaticamente', onConcluido }) {
  const [fase, setFase] = useState('inicio'); // inicio | analisando | previa | gravando | pronto
  const [progresso, setProgresso] = useState('');
  const [analise, setAnalise] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [erro, setErro] = useState('');
  const [mostrarTodos, setMostrarTodos] = useState(false);

  const fechar = () => { setFase('inicio'); setAnalise(null); setResultado(null); setErro(''); setProgresso(''); setMostrarTodos(false); };

  const analisar = async () => {
    setErro('');
    setFase('analisando');
    try {
      const dados = await analisarDevolutivasAutomaticamente({
        faturaId,
        transportadora,
        onProgress: (p) => setProgresso(p.etapa === 'recalculando' ? `Recalculando CT-es ${p.feitos}/${p.total}...` : 'Lendo divergências pendentes...'),
      });
      setAnalise(dados);
      setFase('previa');
    } catch (error) {
      setErro(error.message || String(error));
      setFase('inicio');
    }
  };

  const gravar = async () => {
    setErro('');
    setFase('gravando');
    try {
      const retorno = await gravarValidacaoAutomatica({
        analise,
        usuarioNome,
        onProgress: (p) => setProgresso(`Gravando ${p.feitos}/${p.total}...`),
      });
      setResultado(retorno);
      setFase('pronto');
      onConcluido?.(retorno);
    } catch (error) {
      setErro(error.message || String(error));
      setFase('previa');
    }
  };

  const resumo = analise?.resumo;
  const itensVisiveis = analise ? (mostrarTodos ? analise.itens : analise.itens.slice(0, 40)) : [];

  return (
    <div className="hint-box compact" style={{ marginBottom: 10 }}>
      {fase === 'inicio' && (
        <button type="button" className="btn-secondary audit-small-button" onClick={analisar} title="Recalcula com as regras corrigidas os CT-es em que a transportadora respondeu 'Não concordo' e aceita os que passam a bater com o cobrado. Mostra uma prévia antes de gravar.">
          {rotulo}
        </button>
      )}
      {(fase === 'analisando' || fase === 'gravando') && <div style={{ fontSize: 12 }}>{progresso || 'Processando...'}</div>}
      {erro && <div className="error-text">{erro}</div>}

      {fase === 'previa' && resumo && (
        <div>
          <strong>Prévia da validação automática{transportadora ? ` — ${transportadora}` : ''}</strong>
          <div style={{ fontSize: 13, marginTop: 6, lineHeight: 1.6 }}>
            {resumo.total === 0
              ? 'Nenhuma devolutiva "Não concordo" pendente de validação.'
              : (
                <>
                  <div><strong style={{ color: '#14733b' }}>{resumo.aceitos}</strong> CT-e(s) serão aceitos ({moeda(resumo.valorAceito)} cobrados) em {resumo.faturas} fatura(s).</div>
                  <div><strong style={{ color: '#c2410c' }}>{resumo.pendentes}</strong> continuam pendentes ({moeda(resumo.valorPendente)} cobrados): {resumo.comDiferenca} com diferença (restante {moeda(resumo.diferencaPendente)}), {resumo.complementares} complementar(es), {resumo.semCalculo} sem cálculo.</div>
                </>
              )}
            {resumo.pagas > 0 && <div style={{ color: '#92400e' }}>{resumo.pagas} divergência(s) de faturas PAGAS não serão alteradas — listadas abaixo para conferência manual.</div>}
          </div>

          {itensVisiveis.length > 0 && (
            <div className="sim-analise-tabela-wrap" style={{ maxHeight: 300, overflow: 'auto', marginTop: 8 }}>
              <table className="sim-analise-tabela">
                <thead><tr><th>Fatura</th><th>CT-e</th><th>Cobrado</th><th>Recalculado</th><th>Resultado</th><th>Motivo</th></tr></thead>
                <tbody>
                  {itensVisiveis.map((item) => {
                    const rotuloDecisao = ROTULO_DECISAO[item.decisao] || ROTULO_DECISAO.PENDENTE;
                    return (
                      <tr key={item.linha.id}>
                        <td>{item.fatura?.numero_fatura || '-'}</td>
                        <td>{item.linha.numero_cte || String(item.linha.chave).slice(-9)}</td>
                        <td>{moeda(item.valorCobrado)}</td>
                        <td>{item.valorCalculado == null ? '-' : moeda(item.valorCalculado)}</td>
                        <td style={{ color: rotuloDecisao.cor, fontWeight: 600 }}>{rotuloDecisao.texto}</td>
                        <td style={{ fontSize: 12, maxWidth: 360 }}>{item.observacao}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {analise.itens.length > 40 && (
            <button type="button" className="btn-secondary audit-small-button" style={{ marginTop: 6 }} onClick={() => setMostrarTodos((v) => !v)}>
              {mostrarTodos ? 'Mostrar só os 40 primeiros' : `Mostrar todos (${analise.itens.length})`}
            </button>
          )}

          {analise.pagas.length > 0 && (
            <div style={{ marginTop: 8, fontSize: 12 }}>
              <strong>Faturas PAGAS (não alteradas) — conferir manualmente:</strong>
              <div className="sim-analise-tabela-wrap" style={{ maxHeight: 160, overflow: 'auto', marginTop: 4 }}>
                <table className="sim-analise-tabela">
                  <thead><tr><th>Fatura</th><th>Status</th><th>CT-e</th><th>Cobrado</th><th>Cobrança acima</th></tr></thead>
                  <tbody>
                    {analise.pagas.map(({ linha, fatura }) => (
                      <tr key={linha.id}>
                        <td>{fatura?.numero_fatura || linha.numero_fatura || '-'}</td>
                        <td>{fatura?.status || '-'}</td>
                        <td>{linha.numero_cte || String(linha.chave).slice(-9)}</td>
                        <td>{moeda(linha.valor_cobrado)}</td>
                        <td>{moeda(linha.diferenca)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            {resumo.total > 0 && (
              <button type="button" className="btn-primary audit-small-button" onClick={gravar}>
                Confirmar e gravar ({resumo.aceitos} aceito(s), {resumo.pendentes} com observação)
              </button>
            )}
            <button type="button" className="btn-secondary audit-small-button" onClick={fechar}>Cancelar</button>
          </div>
        </div>
      )}

      {fase === 'pronto' && resultado && (
        <div style={{ fontSize: 13 }}>
          <strong style={{ color: '#14733b' }}>Validação automática concluída.</strong>{' '}
          {resultado.aceitos} CT-e(s) aceitos, {resultado.observacoes} mantidos pendentes com observação, {resultado.faturasAprovadas} fatura(s) com todas as devolutivas aceitas (confirmação aprovada, aptas a liberar).
          {resultado.erros.length > 0 && <div className="error-text">{resultado.erros.length} erro(s): {resultado.erros.slice(0, 3).join(' | ')}</div>}
          <div style={{ marginTop: 6 }}><button type="button" className="btn-secondary audit-small-button" onClick={fechar}>Fechar</button></div>
        </div>
      )}
    </div>
  );
}
