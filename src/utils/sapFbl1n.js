// Relatorio de partidas individuais de fornecedores do SAP GUI (FBL1N), exportado pelo robo
// ou a mao (Lista > Exportar > Planilha). Traz as mesmas partidas da "Exportacao SAPUI5" do
// Fiori (Administrar itens fornecedor), mas com outros nomes de coluna e SEM o CNPJ: o
// fornecedor vem pela Conta (codigo do fornecedor no SAP). Aqui cada linha vira uma linha
// no formato do SAPUI5, com o CNPJ achado pelo de-para conta -> CNPJ, e o resto da
// importacao (conciliacao de faturas, partidas de CT-e) segue igual.

const digitos = (v) => String(v ?? '').replace(/\D/g, '');

// Codigo do fornecedor como o SAP mostra: so digitos perdem os zeros a esquerda ("0000039774" -> "39774");
// codigos com letra (ex.: CEN6002) ficam como estao.
export function normalizarContaSap(valor) {
  const texto = String(valor ?? '').trim().toUpperCase();
  if (!texto) return '';
  return /^\d+$/.test(texto) ? String(Number(texto)) : texto;
}

const primeiro = (row, nomes) => {
  for (const nome of nomes) {
    const v = row[nome];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return '';
};

const COLUNAS = {
  documento: ['Nº documento', 'N documento', 'Nº doc.', 'Document Number'],
  conta: ['Conta', 'Fornecedor', 'Account', 'Vendor'],
  referencia: ['Referência', 'Referencia', 'Reference'],
  montante: ['Montante em moeda interna', 'Montante em MI', 'Montante em moeda doc.', 'Montante', 'Amount in local currency'],
  moeda: ['Moeda interna', 'Moeda', 'Local Currency', 'Currency'],
  compensacao: ['Doc.compensação', 'Doc.compensacao', 'Documento de compensação', 'Clearing Document'],
  dataCompensacao: ['Data de compensação', 'Data compensação', 'Data de compensacao', 'Clearing date'],
  // Data de lancamento (BUDAT) e obrigatoria: a "Data de entrada" e o dia da digitacao e no fechamento pode cair em outro mes.
  dataLancamento: ['Data de lançamento', 'Data lçto.', 'Data de lancamento', 'Posting Date'],
  dataDocumento: ['Data do documento', 'Data documento', 'Document Date'],
  vencimento: ['Vencimento líquido', 'Venc.líquido', 'Vencimento liquido', 'Net due date'],
  atribuicao: ['Atribuição', 'Atribuicao', 'Assignment'],
  empresa: ['Empresa', 'Company Code'],
  texto: ['Texto', 'Texto de item', 'Text'],
  usuario: ['Nome do usuário', 'Nome do usuario', 'Usuário', 'User Name'],
};

// FBL1N: tem Nº documento + Conta + Referencia + montante em moeda interna e NAO tem as colunas do SAPUI5.
export function pareceRelatorioFbl1n(headers = []) {
  const h = new Set(headers.map((x) => String(x || '').trim()));
  const tem = (lista) => lista.some((n) => h.has(n));
  return tem(COLUNAS.documento) && tem(['Conta', 'Account']) && tem(COLUNAS.referencia)
    && tem(COLUNAS.montante) && !h.has('Montante (ME)');
}

export function contasDoRelatorioFbl1n(rows = []) {
  return [...new Set(rows.map((r) => normalizarContaSap(primeiro(r, COLUNAS.conta))).filter(Boolean))];
}

const numero = (v) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0);

// dePara: Map conta -> { cnpj, nome }. Devolve as linhas no formato do SAPUI5 e as contas sem CNPJ conhecido
// (essas linhas seguem sem CNPJ: nao casam com nada e entram no resumo para completar o de-para).
export function converterFbl1nParaSapui5(rows = [], dePara = new Map()) {
  // Sem a data de lancamento a partida de CT-e iria para a base sem data (e apagaria a data de quem ja
  // estava gravado): a provisao por competencia depende dela. A importacao para e pede a coluna.
  const cabecalho = new Set(rows.length ? Object.keys(rows[0]) : []);
  const semDataLancamento = rows.length > 0 && !COLUNAS.dataLancamento.some((n) => cabecalho.has(n));
  const linhas = [];
  const contasSemCnpj = new Map();
  for (const row of rows) {
    const documento = String(primeiro(row, COLUNAS.documento)).trim();
    // Ultima linha da exportacao e o total (sem documento).
    if (!documento) continue;
    const conta = normalizarContaSap(primeiro(row, COLUNAS.conta));
    const cadastro = dePara.get(conta);
    const cnpj = digitos(cadastro?.cnpj);
    if (!cnpj) contasSemCnpj.set(conta, (contasSemCnpj.get(conta) || 0) + 1);
    const compensacao = String(primeiro(row, COLUNAS.compensacao)).trim();
    linhas.push({
      'Referência': String(primeiro(row, COLUNAS.referencia)).trim(),
      'Nome do fornecedor': String(cadastro?.nome || '').trim(),
      Fornecedor: conta,
      'Nº ID fiscal 1': cnpj,
      'Montante (ME)': numero(primeiro(row, COLUNAS.montante)),
      Moeda: String(primeiro(row, COLUNAS.moeda) || 'BRL').trim(),
      'Lançamento contábil': documento,
      'Lançto.compensação': compensacao,
      // No SAPUI5: 1 = compensado, 2 = em aberto.
      'Status comp.': compensacao ? '1' : '2',
      'Data de compensação': primeiro(row, COLUNAS.dataCompensacao),
      'Dt.lançamento': primeiro(row, COLUNAS.dataLancamento),
      'Dt.lçto.cont.': primeiro(row, COLUNAS.dataDocumento),
      'Data vencimento líq.': primeiro(row, COLUNAS.vencimento),
      'Atribuição': String(primeiro(row, COLUNAS.atribuicao)).trim(),
      Empresa: String(primeiro(row, COLUNAS.empresa)).trim(),
      'Texto de item': String(primeiro(row, COLUNAS.texto)).trim(),
      'Lançamento contábil criado por': String(primeiro(row, COLUNAS.usuario)).trim(),
    });
  }
  return { linhas, contasSemCnpj, semDataLancamento };
}

// De-para tirado de um relatorio SAPUI5 (que traz Fornecedor + CNPJ + nome na mesma linha).
export function deParaDoSapui5(rows = []) {
  const porConta = new Map();
  for (const row of rows) {
    const conta = normalizarContaSap(row.Fornecedor);
    const cnpj = digitos(row['Nº ID fiscal 1'] ?? row['No ID fiscal 1']);
    if (!conta || cnpj.length !== 14 || /^0+$/.test(cnpj)) continue;
    porConta.set(conta, { codigo_fornecedor: conta, cnpj, nome: String(row['Nome do fornecedor'] ?? '').trim() || null });
  }
  return [...porConta.values()];
}
