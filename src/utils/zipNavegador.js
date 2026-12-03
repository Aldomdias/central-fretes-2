// Arquivos dentro de um .zip (ex.: XMLs de CT-e baixados zipados), sem biblioteca: lê o diretório central do zip
// e descompacta com DecompressionStream('deflate-raw') (navegadores atuais e Node 20+). Os bytes saem exatamente
// como foram compactados: a assinatura digital do XML continua válida.
// extrairZip é AUTOCONTIDA (sem nada de fora): o portal da transportadora embute o código dela na página
// (api/portal-antecipacao), que não carrega o bundle do app.

// buffer: ArrayBuffer/Uint8Array do .zip; filtro(nome) escolhe os arquivos (nome sem pasta).
// Devolve [{ nome, bytes: Uint8Array }]. Pastas, __MACOSX e arquivos de fora do filtro ficam de fora.
export async function extrairZip(buffer, filtro) {
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let fim = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i -= 1) {
    if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  }
  if (fim < 0) throw new Error('Arquivo .zip inválido ou corrompido.');
  const total = dv.getUint16(fim + 10, true);
  let p = dv.getUint32(fim + 16, true);
  const utf8 = new TextDecoder('utf-8');
  const latin = new TextDecoder('latin1');
  const saida = [];
  for (let n = 0; n < total; n += 1) {
    if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('Arquivo .zip inválido (diretório central).');
    const flags = dv.getUint16(p + 8, true);
    const metodo = dv.getUint16(p + 10, true);
    const tamComp = dv.getUint32(p + 20, true);
    const lNome = dv.getUint16(p + 28, true);
    const lExtra = dv.getUint16(p + 30, true);
    const lComent = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const nomeBytes = u8.subarray(p + 46, p + 46 + lNome);
    const nome = (flags & 0x800 ? utf8 : latin).decode(nomeBytes);
    p += 46 + lNome + lExtra + lComent;
    if (nome.endsWith('/') || /(^|\/)__MACOSX\//.test(nome)) continue;
    const base = nome.split(/[\\/]/).pop();
    if (!base || base.startsWith('._') || (filtro && !filtro(base))) continue;
    if (flags & 1) throw new Error(`${base}: zip com senha não é aceito.`);
    if (tamComp === 0xffffffff) throw new Error(`${base}: zip grande demais (ZIP64) não é aceito; divida em zips menores.`);
    const ini = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const comp = u8.subarray(ini, ini + tamComp);
    let bytes;
    if (metodo === 0) bytes = comp.slice();
    else if (metodo === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('este navegador não abre .zip: descompacte e envie os arquivos.');
      const fluxo = new Blob([comp]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      bytes = new Uint8Array(await new Response(fluxo).arrayBuffer());
    } else throw new Error(`${base}: método de compactação ${metodo} não suportado.`);
    saida.push({ nome: base, bytes });
  }
  return saida;
}

export const ehZip = (nome = '') => /\.zip$/i.test(String(nome));

// Lista de arquivos (File) com os .zip trocados pelos arquivos de dentro que passam no filtro (viram File também).
// Devolve { arquivos, avisos }: zip ilegível ou sem nenhum arquivo válido vira aviso, não derruba a seleção.
export async function expandirZips(lista = [], filtro = () => true, tipo = 'application/octet-stream') {
  const arquivos = [];
  const avisos = [];
  for (const a of Array.from(lista || [])) {
    if (!ehZip(a.name)) { if (filtro(a.name)) arquivos.push(a); continue; }
    try {
      // eslint-disable-next-line no-await-in-loop
      const dentro = await extrairZip(await a.arrayBuffer(), filtro);
      if (!dentro.length) avisos.push(`${a.name}: nenhum arquivo válido dentro do zip.`);
      dentro.forEach((d) => arquivos.push(new File([d.bytes], d.nome, { type: tipo })));
    } catch (e) {
      avisos.push(`${a.name}: ${e.message}`);
    }
  }
  return { arquivos, avisos };
}
