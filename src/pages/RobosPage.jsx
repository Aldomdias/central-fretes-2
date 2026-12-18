import { useState } from 'react';
import ReprocessarCteRobo from './robos/ReprocessarCteRobo';
import CorrecaoSaldoRobo from './robos/CorrecaoSaldoRobo';
import LancamentoNfseRobo from './robos/LancamentoNfseRobo';
import LancamentoCteRobo from './robos/LancamentoCteRobo';
import HistoricoLancamentos from './robos/HistoricoLancamentos';

import AuditorRobo from './robos/AuditorRobo';
import IdentificadorFaturasRobo from './robos/IdentificadorFaturasRobo';
import ConferenciaFaturasEmailRobo from './robos/ConferenciaFaturasEmailRobo';
import BoletosPastaRobo from './robos/BoletosPastaRobo';
import FilaXmlRobo from './robos/FilaXmlRobo';

const ROBOS = [
  { chave: 'auditor-faturas', titulo: 'Robô Auditor', descricao: 'Audita as faturas novas das transportadoras da lista: laudo ao transportador se houver desconto, aprovação se estiver correta, sempre com o auditor responsável em cópia. Faturas corretas já vão para a aprovação da gestão; o laudo pode sair por e-mail (manual, automático após o OK do auditor ou direto).', componente: AuditorRobo },
  { chave: 'faturas-email-amd', titulo: 'Faturas do e-mail x AMD', descricao: 'Todo dia útil às 8h a IA confere as faturas que chegaram nas caixas de faturas e de EDI (o dia anterior; segunda cobre sexta e o fim de semana) contra o que entrou na AMD. Aqui cada auditor vê, da sua carteira, o que chegou no e-mail e não está integrado (ou veio com valor diferente) e marca como tratado.', componente: ConferenciaFaturasEmailRobo },
  { chave: 'identificador-faturas', titulo: 'Robô identificador de faturas', descricao: 'Cada auditor cadastra a transportadora que não envia fatura e o tipo de faturamento (semanal, quinzenal, mensal). O robô confere se saiu fatura no período e quantos CT-es dos últimos 30 dias estão sem fatura vinculada, e avisa o transportador por e-mail (auditor e grupo da auditoria em cópia).', componente: IdentificadorFaturasRobo },
  { chave: 'boletos-pasta', titulo: 'Robô de boletos', descricao: 'Lê a pasta “Verum protocolo - Boletos” do SharePoint (sincronizada no PC), confere valor e vencimento de cada boleto com a fatura e guarda o boleto no sistema. Roda no PC a cada 30 minutos; aqui você acompanha as rodadas e o que ficou para revisar.', componente: BoletosPastaRobo },
  { chave: 'fila-xml', titulo: 'Fila de XML (partidas SAP)', descricao: 'CT-e cujo XML foi enviado à Verum pela fatura: o robô de partidas do PC reprocessa na ZMMCTE_PED_LOG (lotes de 10) e grava a partida. Quantos foram para a fila, quantos escrituraram e o que ficou pendente.', componente: FilaXmlRobo },
  { chave: 'reprocessar-cte', titulo: 'Escrituração (Reprocessar CT-e)', descricao: 'Exporta os CT-e com erro do SAP e reprocessa (escritura) em lotes; os que ganham MIRO já entram na base de partidas. Substitui a planilha “Reprocessar Cte”.', componente: ReprocessarCteRobo },
  { chave: 'correcao-saldo', titulo: 'Correção de saldo', descricao: 'Corrige o valor líquido do pedido dos CT-e com erro de saldo e reprocessa; os que ganham MIRO já entram na base de partidas. Substitui a planilha “Ajuste de saldo”.', componente: CorrecaoSaldoRobo },
  { chave: 'lancamento-nfse', titulo: 'Lançamento NFS-e', descricao: 'Cria o pedido (ME21N) e a MIRO das notas de serviço das transportadoras. Substitui a planilha “Lançamento NFS-e”.', componente: LancamentoNfseRobo },
  { chave: 'lancamento-cte', titulo: 'Lançamento CT-e', descricao: 'Lê os XMLs dos CT-e, acha o centro de custo no SAP e cria o pedido (ME21N) e a MIRO; o CT-e com MIRO já entra na base de partidas. Substitui a planilha “Lançamento CT-e”.', componente: LancamentoCteRobo },
  { chave: 'historico-lancamentos', titulo: 'Acompanhamento de lançamentos', descricao: 'Quantas notas e CT-e foram lançados por mês, com o detalhe de cada documento.', componente: HistoricoLancamentos },
];

export default function RobosPage() {
  const [ativo, setAtivo] = useState(ROBOS[0].chave);
  const robo = ROBOS.find((r) => r.chave === ativo) || ROBOS[0];
  const Componente = robo.componente;

  return (
    <div className="page-stack">
      <div className="page-header">
        <div>
          <h1>Automação</h1>
          <p>Robôs que substituem planilhas e rotinas manuais. Cada robô prepara os dados aqui e gera o script que roda no seu computador.</p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        {ROBOS.map((r) => (
          <button key={r.chave} type="button" onClick={() => setAtivo(r.chave)} className={r.chave === ativo ? 'btn-primary' : 'btn-secondary'} title={r.descricao}>{r.titulo}</button>
        ))}
        <button type="button" className="btn-secondary" disabled title="Novos robôs entram aqui">+ Novo robô (em breve)</button>
      </div>

      <p style={{ margin: '0 0 12px', color: '#475569' }}>{robo.descricao}</p>
      <Componente onAbrirRobo={setAtivo} />
    </div>
  );
}
