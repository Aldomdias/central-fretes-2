import * as XLSX from 'xlsx';

const EXT_PLANILHA = new Set(['xlsx', 'xls', 'xlsb', 'xlsm', 'csv']);
const EXT_IMAGEM = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff']);
const MAX_PAGINAS_PDF = 20;
const MAX_BYTES_VISUAL = 20 * 1024 * 1024;

export const extensaoTabela = (nome = '') => String(nome).split('.').pop().toLowerCase();
export const ehImagemTabela = (nome) => EXT_IMAGEM.has(extensaoTabela(nome));
export const ehPdfTabela = (nome) => extensaoTabela(nome) === 'pdf';
export const ehEntradaTabela = (nome) => EXT_PLANILHA.has(extensaoTabela(nome)) || ehPdfTabela(nome) || ehImagemTabela(nome);

export function linhasDoTextoTabela(texto = '') {
  return String(texto).split(/\r?\n/).map((linha) => linha.trim()).filter(Boolean).map((linha) => {
    const celulas = linha.split(/\t|\s{2,}|\s*\|\s*|\s*;\s*/).map((v) => v.trim()).filter(Boolean);
    return celulas.length > 1 ? celulas : [linha];
  });
}

function planilhaVirtual(nome, abas) {
  const wb = XLSX.utils.book_new();
  abas.forEach(({ nome: aba, linhas }) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), String(aba).slice(0, 31)));
  return { nome: `${nome.replace(/\.[^.]+$/, '')}-extraido.xlsx`, bytes: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), origemVisual: nome };
}

async function ocrImagem(bytes) {
  const [{ createWorker, OEM, PSM }, porModulo] = await Promise.all([import('tesseract.js'), import('@tesseract.js-data/por')]);
  const por = porModulo.default || porModulo;
  const worker = await createWorker('por', OEM.LSTM_ONLY, { langPath: por.langPath, gzip: por.gzip, cacheMethod: 'none' });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: '1' });
    const r = await worker.recognize(bytes);
    return linhasDoTextoTabela(r?.data?.text || '');
  } finally {
    await worker.terminate();
  }
}

function linhasPdfComPosicao(conteudo) {
  const itens = (conteudo?.items || []).filter((i) => String(i.str || '').trim()).map((i) => ({ texto: String(i.str).trim(), x: Number(i.transform?.[4] || 0), y: Number(i.transform?.[5] || 0) }));
  const grupos = [];
  itens.sort((a, b) => b.y - a.y || a.x - b.x).forEach((item) => {
    let grupo = grupos.find((g) => Math.abs(g.y - item.y) <= 2.5);
    if (!grupo) { grupo = { y: item.y, itens: [] }; grupos.push(grupo); }
    grupo.itens.push(item);
  });
  return grupos.sort((a, b) => b.y - a.y).map((g) => g.itens.sort((a, b) => a.x - b.x).map((i) => i.texto));
}

async function linhasPdf(bytes) {
  if (!globalThis.pdfjsWorker) globalThis.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  if (pdf.numPages > MAX_PAGINAS_PDF) throw new Error(`PDF com ${pdf.numPages} paginas; limite automatico: ${MAX_PAGINAS_PDF}.`);
  const abas = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const pagina = await pdf.getPage(n); // eslint-disable-line no-await-in-loop
    let linhas = linhasPdfComPosicao(await pagina.getTextContent()); // eslint-disable-line no-await-in-loop
    if (!linhas.length) {
      const { createCanvas } = await import('@napi-rs/canvas');
      const viewport = pagina.getViewport({ scale: 2 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await pagina.render({ canvasContext: canvas.getContext('2d'), viewport }).promise; // eslint-disable-line no-await-in-loop
      linhas = await ocrImagem(canvas.toBuffer('image/png')); // eslint-disable-line no-await-in-loop
    }
    abas.push({ nome: `Pagina ${n}`, linhas: linhas.length ? linhas : [['(pagina sem texto reconhecivel)']] });
  }
  return abas;
}

export async function normalizarEntradaTabela(arquivo) {
  if (!arquivo?.nome || !Buffer.isBuffer(arquivo.bytes)) throw new Error('Anexo invalido.');
  if (EXT_PLANILHA.has(extensaoTabela(arquivo.nome))) return arquivo;
  if (!ehEntradaTabela(arquivo.nome)) throw new Error(`Formato nao aceito: ${arquivo.nome}`);
  if (arquivo.bytes.length > MAX_BYTES_VISUAL) throw new Error(`Arquivo visual acima de ${MAX_BYTES_VISUAL / 1024 / 1024} MB: ${arquivo.nome}`);
  if (ehPdfTabela(arquivo.nome)) return planilhaVirtual(arquivo.nome, await linhasPdf(arquivo.bytes));
  const linhas = await ocrImagem(arquivo.bytes);
  if (!linhas.length) throw new Error(`Nao consegui reconhecer texto em ${arquivo.nome}.`);
  return planilhaVirtual(arquivo.nome, [{ nome: 'Imagem OCR', linhas }]);
}
