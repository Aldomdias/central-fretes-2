// Cadastro direto de tabela via ADA: formata e grava na negociacao em um unico passo.
// Requer: ROBO_URL_BASE (ou VITE_APP_URL) + CRON_SECRET (se configurado no Vercel).

const PALAVRAS_CADASTRO = /\b(cadastr|enviar? para negoci|lev[ae]r? para negoci|subir? para negoci|aplicar? na negoci|salvar? na negoci|gravar? na negoci)\b/i;

// Detecta se o texto do usuario pediu cadastro direto na negociacao.
export function pediuCadastroDireto(texto = '') {
  return PALAVRAS_CADASTRO.test(texto);
}

// Apenas GESTAO pode gravar tabelas de transportadora.
export function podeCadastrarDireto(perfil = '') {
  return perfil === 'GESTAO';
}

// Chama o endpoint /api/ada-negociacao (service role no servidor).
// conv = pacote AMD (tabela.conv); comp = resultado da comparacao (nao enviado, so para log futuro).
export async function cadastrarTabelaDireto(db, p, conv, _comp) {
  const negociacaoId = p?.origem?.negociacao_id;
  if (!negociacaoId) throw new Error('Pergunta nao tem negociacao vinculada. Verifique se a pergunta foi criada pelo modulo "Formatar tabela".');

  const base = String(
    process.env.ROBO_URL_BASE || process.env.VITE_APP_URL || 'https://central-fretes-2.vercel.app'
  ).replace(/\/$/, '');

  const headers = { 'Content-Type': 'application/json' };
  const segredo = process.env.CRON_SECRET;
  if (segredo) headers.authorization = `Bearer ${segredo}`;

  const resp = await fetch(`${base}/api/ada-negociacao`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ perguntaId: p.id, pacote: conv }),
  });

  if (!resp.ok) {
    let msg = `Endpoint retornou ${resp.status}`;
    try { const j = await resp.json(); msg = j.error || msg; } catch (_) { /* ignora */ }
    throw new Error(`Falha ao cadastrar tabela na negociacao: ${msg}`);
  }

  return resp.json();
}
