import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { extrairZip } from '../src/utils/zipNavegador.js';

const XML = '<?xml version="1.0" encoding="UTF-8"?><cteProc><protCTe><chCTe>123</chCTe></protCTe></cteProc>\n';

test('zip: devolve os XMLs com os bytes exatamente iguais (compactado e sem compactacao)', async () => {
  const original = strToU8(XML.repeat(50));
  const zip = zipSync({
    'pasta/CTe1.xml': [original, { level: 9 }],
    'CTe2.XML': [strToU8(XML), { level: 0 }],
    'leia-me.txt': strToU8('x'),
    '__MACOSX/pasta/._CTe1.xml': strToU8('lixo'),
  });
  const r = await extrairZip(zip, (n) => /\.xml$/i.test(n));
  assert.deepEqual(r.map((x) => x.nome).sort(), ['CTe1.xml', 'CTe2.XML']);
  assert.deepEqual(r.find((x) => x.nome === 'CTe1.xml').bytes, original);
  assert.equal(new TextDecoder().decode(r.find((x) => x.nome === 'CTe2.XML').bytes), XML);
});

test('zip: sem filtro traz tudo; arquivo que nao e zip da erro claro', async () => {
  const r = await extrairZip(zipSync({ 'a.pdf': strToU8('%PDF-1.4') }));
  assert.equal(r.length, 1);
  await assert.rejects(() => extrairZip(strToU8('nao sou zip')), /zip inválido/);
});

test('zip: a funcao e autocontida (o portal embute o codigo dela na pagina)', async () => {
  // eslint-disable-next-line no-new-func
  const copia = new Function(`return ${extrairZip.toString()}`)();
  const r = await copia(zipSync({ 'x.xml': strToU8(XML) }), (n) => n.endsWith('.xml'));
  assert.equal(new TextDecoder().decode(r[0].bytes), XML);
});
