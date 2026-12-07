import { useState } from 'react';
import { cadastrarNaTransportadora, carregarPacoteAmd, enviarParaNegociacao, situacaoNoCadastro } from '../services/adaCadastroService';
import { urlAnexo } from '../services/iaPerguntasService';
import { enviarTabelaFisica } from '../services/tabelasFisicasService';
import { usuarioPodeEditarTransportadoras } from '../utils/authLocal';

// Tabela pronta da ADA: a pessoa decide o destino. Nada e gravado sem clique e confirmacao.
export default function AdaEnviarTabela({ pergunta, sessao }) {
  const [ocupado, setOcupado] = useState('');
  const [msg, setMsg] = useState(null);
  const ultima = [...(pergunta.mensagens || [])].reverse().find((m) => m.autor !== 'usuario' && m.tipo !== 'andamento');
  const anexo = pergunta.atendente === 'ADA' && pergunta.categoria === 'FORMATAR_TABELA' && (ultima?.anexos || []).find((a) => /-amd\.json$/i.test(a.nome || ''));
  if (!anexo) return null;
  const rodar = async (qual, acao) => {
    setOcupado(qual);
    setMsg(null);
    try {
      const pacote = await carregarPacoteAmd(anexo);
      const resumo = `${pacote.transportadora} · ${pacote.origem} · ${pacote.canal}\n${pacote.rotas.length} rotas, ${pacote.cotacoes.length} preços, ${pacote.taxas.length} taxas por destino\nVigência: ${pacote.vigencia || 'da planilha'}`;
      const texto = await acao(pacote, resumo);
      setMsg(texto ? { ok: true, texto } : null);
    } catch (e) {
      setMsg({ ok: false, texto: e.message });
    } finally {
      setOcupado('');
    }
  };
  const negociar = () => rodar('neg', async (pacote, resumo) => {
    if (!window.confirm(`Criar negociação com esta tabela?\n\n${resumo}`)) return '';
    const t = await enviarParaNegociacao({ pacote, pergunta, sessao, onProgress: (x) => setMsg({ ok: true, texto: x }) });
    return t ? 'Enviada para Negociações, em negociação. Ainda não vale no cálculo.' : '';
  });
  const cadastrar = () => rodar('cad', async (pacote, resumo) => {
    const s = await situacaoNoCadastro(pacote);
    if (!s.ok) throw new Error(s.motivo);
    const verbo = s.modo === 'SUBSTITUIR' ? 'Substituir a tabela principal cadastrada' : 'Cadastrar a nova tabela';
    if (!window.confirm(`${verbo}? Passa a valer no cálculo e na auditoria. A Ada guardará um backup antes e restaurará automaticamente se a conferência falhar.\n\n${resumo}\n\nGeneralidades: ${(pacote.informadas || []).length ? pacote.informadas.join(', ') : 'nenhuma informada'}`)) return '';
    const r = await cadastrarNaTransportadora({ pacote, perguntaNumero: pergunta.numero, executadoPor: sessao?.nome || sessao?.email || 'ADA' });
    const originais = (pergunta.mensagens || []).filter((m) => m.autor === 'usuario').flatMap((m) => m.anexos || []).filter((a) => !/-amd\.json$|-conferencia\.xlsx$|-verum\.xlsx$|-migration\.sql$/i.test(a.nome || ''));
    let arquivados = 0; const falhas = [];
    for (const a of originais) {
      try {
        // Copia do bucket da conversa para o arquivo oficial da transportadora.
        // eslint-disable-next-line no-await-in-loop
        const resp = await fetch(urlAnexo(a));
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        // eslint-disable-next-line no-await-in-loop
        await enviarTabelaFisica(s.transportadora.id, s.transportadora.nome, new File([await resp.blob()], a.nome, { type: resp.headers.get('content-type') || '' }), { observacao: `Arquivado automaticamente pela ADA — pedido #${pergunta.numero}; backup ${r.backup}.`, enviadoPor: sessao?.nome || sessao?.email || 'ADA', origem: pacote.origem, dataDocumento: pacote.vigencia || '' });
        arquivados += 1;
      } catch (e) { falhas.push(`${a.nome}: ${e.message}`); }
    }
    return `${r.modo === 'SUBSTITUIR' ? 'Substituída' : 'Cadastrada'} em ${r.transportadora}: ${r.rotas} rotas, ${r.cotacoes} preços e ${r.taxas} taxas, conferidos no banco. Backup: ${r.backup}. Originais arquivados: ${arquivados}/${originais.length}.${falhas.length ? ` Atenção no arquivo: ${falhas.join('; ')}` : ''}`;
  });
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'grid', gap: 8 }}>
      <strong style={{ fontSize: 13 }}>Tabela pronta no formato AMD. Para onde envio?</strong>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn-primary" disabled={Boolean(ocupado)} onClick={negociar}>{ocupado === 'neg' ? 'Enviando...' : 'Enviar para Negociações'}</button>
        {usuarioPodeEditarTransportadoras(sessao) && <button type="button" className="btn-secondary" disabled={Boolean(ocupado)} onClick={cadastrar}>{ocupado === 'cad' ? 'Cadastrando...' : 'Cadastrar na transportadora'}</button>}
      </div>
      <small style={{ color: 'var(--muted)' }}>A Ada salva backup, preserva tabelas alternativas, confere o espelhamento e arquiva os arquivos originais.</small>
      {msg && <div style={{ fontSize: 13, color: msg.ok ? '#166534' : '#b91c1c' }}>{msg.texto}</div>}
    </div>
  );
}
