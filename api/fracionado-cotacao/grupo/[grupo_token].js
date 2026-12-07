/**
 * Portal de grupo para o transportador: um único link mostra todas as tabelas pendentes.
 *
 * GET  /api/fracionado-cotacao/grupo/<grupo_token>  → página HTML
 * POST acao=identificar (cnpj)                      → valida CNPJ e devolve lista de convites
 */
import { createClient } from '@supabase/supabase-js';

function getClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRole) throw new Error('Portal indisponível: variáveis SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY não configuradas.');
  return createClient(url, serviceRole, { auth: { persistSession: false } });
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');
function cnpjValido(c) {
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const dv = (base) => {
    let soma = 0; let peso = base.length - 7;
    for (const d of base) { soma += Number(d) * peso; peso -= 1; if (peso < 2) peso = 9; }
    const r = soma % 11; return r < 2 ? 0 : 11 - r;
  };
  return dv(c.slice(0, 12)) === Number(c[12]) && dv(c.slice(0, 13)) === Number(c[13]);
}
const fmtCnpj = (c) => String(c || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') || c;

const STATUS_COR = { PENDENTE: '#6B7280', EM_PREENCHIMENTO: '#D97706', ENVIADO: '#1D9E75', CANCELADO: '#B91C1C', EXPIRADO: '#7C3AED' };
const STATUS_TXT = { PENDENTE: 'Aguardando preenchimento', EM_PREENCHIMENTO: 'Em preenchimento', ENVIADO: 'Enviado ✓', CANCELADO: 'Cancelado', EXPIRADO: 'Expirado' };
const CANAL_TXT = { B2C: 'B2C', ATACADO: 'Atacado', AMBOS: 'B2C + Atacado' };
const MOD_TXT = { PERCENTUAL: 'Frete percentual', FAIXA_PESO: 'Frete por faixa de peso', PROPRIA: 'Tabela própria' };

function statusEfetivo(cv) {
  if (cv.status === 'CANCELADO' || cv.status === 'ENVIADO') return cv.status;
  if (cv.expira_em && new Date(cv.expira_em).getTime() < Date.now()) return 'EXPIRADO';
  return cv.status;
}

function origemTxt(cv) {
  const lista = Array.isArray(cv.origens) ? cv.origens.filter(Boolean) : [];
  if (lista.length) return lista.join(', ');
  return cv.origem || '';
}

function linkIndividual(cv, baseUrl) {
  return `${baseUrl}/api/fracionado-cotacao/${cv.token}`;
}

function paginaGrupo(transportadora, campanha) {
  const titulo = `Tabelas de frete fracionado — ${esc(transportadora)}`;
  const subtitulo = campanha ? ` · Campanha: ${esc(campanha)}` : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${titulo}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eef3f9;color:#0f172a;font-family:Arial,Helvetica,sans-serif;font-size:15px}
.page{width:98%;max-width:900px;margin:16px auto;background:#fff;border:1px solid #dbe3ef;border-radius:14px;overflow:hidden}
header{padding:22px 30px;background:#06183d;color:#fff}header h1{margin:0 0 6px;font-size:22px}header p{margin:3px 0;color:#cbd5e1;font-size:14px}
.corpo{padding:24px 28px}label{display:block;font-size:14px;font-weight:bold;margin:12px 0 4px;color:#334155}
input{width:100%;max-width:360px;padding:11px 12px;border:1px solid #94a3b8;border-radius:8px;font-size:16px;background:#fff}
button{background:#185FA5;color:#fff;border:0;border-radius:8px;padding:11px 22px;font-size:15px;font-weight:bold;cursor:pointer;margin-top:10px}
button:disabled{opacity:.5;cursor:default}
.msg{padding:11px 14px;border-radius:8px;margin:12px 0;font-size:14px}
.erro{background:#fee2e2;color:#991b1b}.ok{background:#dcfce7;color:#166534}
.card{border:1px solid #dbe3ef;border-radius:12px;padding:18px 20px;margin:14px 0;display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap}
.card.enviado{background:#f0fdf4;border-color:#bbf7d0}
.card.expirado{background:#f5f3ff;border-color:#c4b5fd;opacity:.8}
.card.cancelado{background:#fafafa;border-color:#e5e7eb;opacity:.7}
.badge{display:inline-block;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;color:#fff}
.btn-preencher{background:#185FA5;color:#fff;border:0;border-radius:8px;padding:9px 18px;font-size:14px;font-weight:700;cursor:pointer;text-decoration:none;white-space:nowrap}
.btn-preencher.enviado{background:#1D9E75}
.info-orig{font-size:13px;color:#64748b;margin-top:4px}
</style></head><body>
<div class="page">
  <header>
    <h1>📋 Tabelas de frete fracionado</h1>
    <p><b>${esc(transportadora)}</b>${subtitulo}</p>
  </header>
  <div class="corpo">
    <div id="id-step">
      <p style="color:#334155;margin:0 0 16px">Para visualizar suas tabelas pendentes, informe o CNPJ da transportadora.</p>
      <label for="cnpj">CNPJ da transportadora</label>
      <input id="cnpj" type="text" placeholder="00.000.000/0001-00" maxlength="18" inputmode="numeric" autocomplete="off">
      <div id="msg-id"></div>
      <button id="btn-entrar" onclick="identificar()">Entrar</button>
    </div>
    <div id="convites-step" style="display:none">
      <p id="bem-vindo" style="margin:0 0 18px;color:#334155"></p>
      <div id="lista"></div>
    </div>
  </div>
</div>
<script>
const BASE = location.origin;
const TOKEN = location.pathname.split('/').pop();

function maskCnpj(v) {
  v = v.replace(/\\D/g,'');
  if(v.length>14)v=v.slice(0,14);
  return v.replace(/^(\\d{2})(\\d{3})(\\d{3})(\\d{4})(\\d{1,2})?/,(m,a,b,c,d,e)=>a+'.'+b+'.'+c+'/'+(d||(e||''))+(e?'-'+e:''));
}
document.getElementById('cnpj').addEventListener('input',function(){this.value=maskCnpj(this.value);});
document.getElementById('cnpj').addEventListener('keydown',function(e){if(e.key==='Enter')identificar();});

async function identificar() {
  const btn = document.getElementById('btn-entrar');
  const cnpj = document.getElementById('cnpj').value;
  const msgEl = document.getElementById('msg-id');
  msgEl.innerHTML='';
  btn.disabled=true;
  btn.textContent='Verificando...';
  try {
    const r = await fetch(location.href, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'identificar',cnpj})});
    const j = await r.json();
    if(j.erro){msgEl.innerHTML='<div class="msg erro">'+esc(j.erro)+'</div>';btn.disabled=false;btn.textContent='Entrar';return;}
    mostrarConvites(j.convites, j.cnpj_fmt);
  } catch(e){msgEl.innerHTML='<div class="msg erro">Erro de conexão. Tente novamente.</div>';btn.disabled=false;btn.textContent='Entrar';}
}

const ST_COR = ${JSON.stringify(STATUS_COR)};
const ST_TXT = ${JSON.stringify(STATUS_TXT)};
const CANAL = ${JSON.stringify(CANAL_TXT)};
const MOD = ${JSON.stringify(MOD_TXT)};

function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function statusEf(cv){
  if(cv.status==='CANCELADO'||cv.status==='ENVIADO')return cv.status;
  if(cv.expira_em&&new Date(cv.expira_em).getTime()<Date.now())return'EXPIRADO';
  return cv.status;
}

function mostrarConvites(convites, cnpjFmt) {
  document.getElementById('id-step').style.display='none';
  const step = document.getElementById('convites-step');
  step.style.display='';
  document.getElementById('bem-vindo').innerHTML = 'Identificado como <b>'+esc(cnpjFmt)+'</b>. Clique em "Preencher tabela" para abrir cada formulário.';
  const lista = document.getElementById('lista');
  if(!convites.length){lista.innerHTML='<p style="color:#64748b">Nenhuma tabela encontrada para este grupo.</p>';return;}
  lista.innerHTML = convites.map(cv=>{
    const st = statusEf(cv);
    const cor = ST_COR[st]||'#6B7280';
    const txt = ST_TXT[st]||st;
    const link = BASE+'/api/fracionado-cotacao/'+cv.token;
    const origens = (Array.isArray(cv.origens)?cv.origens.filter(Boolean):[]).join(', ')||cv.origem||'';
    const enviado = st==='ENVIADO';
    const bloqueado = st==='CANCELADO'||st==='EXPIRADO';
    return '<div class="card '+(enviado?'enviado':bloqueado?st.toLowerCase():'')+'">'+
      '<div>'+
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px">'+
          '<span class="badge" style="background:'+cor+'">'+esc(txt)+'</span>'+
          '<b style="font-size:16px">'+(CANAL[cv.canal]||cv.canal)+'</b>'+
          ' <span style="color:#64748b;font-size:14px">· '+(MOD[cv.modalidade]||cv.modalidade)+'</span>'+
        '</div>'+
        (origens?'<div class="info-orig">Origem: <b>'+esc(origens)+'</b></div>':'')+
        (cv.enviado_em?'<div class="info-orig" style="color:#166534">Enviado em '+new Date(cv.enviado_em).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"})+'</div>':'')+
      '</div>'+
      (!bloqueado?'<a href="'+esc(link)+'" class="btn-preencher '+(enviado?'enviado':'')+'" target="_blank">'+
        (enviado?'Ver / reeditar tabela':'Preencher tabela →')+'</a>':
        '<span style="color:#94a3b8;font-size:13px">'+(st==='CANCELADO'?'Link cancelado':'Link expirado')+'</span>')+
    '</div>';
  }).join('');
}
</script>
</body></html>`;
}

function paginaErro(titulo, detalhe) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titulo)}</title>
<style>body{margin:0;background:#eef3f9;color:#0f172a;font-family:Arial,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px}
.box{max-width:520px;background:#fff;border:1px solid #dbe3ef;border-radius:14px;padding:32px;text-align:center}h1{margin:0 0 10px;font-size:20px}p{color:#475569;line-height:1.5}</style></head>
<body><div class="box"><h1>${esc(titulo)}</h1><p>${esc(detalhe)}</p></div></body></html>`;
}

export default async function handler(req, res) {
  const { grupo_token } = req.query;

  if (!grupo_token || typeof grupo_token !== 'string' || grupo_token.length < 10) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(400).end(paginaErro('Link inválido', 'O link de acesso está incorreto ou incompleto.'));
    return;
  }

  if (req.method === 'GET') {
    let supabase;
    try { supabase = getClient(); } catch {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(503).end(paginaErro('Portal temporariamente indisponível', 'Tente novamente em instantes.'));
      return;
    }
    const { data: convites, error } = await supabase.from('fracionado_convites')
      .select('transportadora,campanha').eq('grupo_token', grupo_token).limit(1);
    if (error || !convites?.length) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(404).end(paginaErro('Link não encontrado', 'Este link de grupo não existe ou foi removido.'));
      return;
    }
    const { transportadora, campanha } = convites[0];
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(paginaGrupo(transportadora, campanha));
    return;
  }

  if (req.method === 'POST') {
    let body;
    try {
      const raw = typeof req.body === 'string' ? req.body : await new Promise((resolve, reject) => {
        let data = '';
        req.on('data', (c) => { data += c; });
        req.on('end', () => resolve(data));
        req.on('error', reject);
      });
      body = JSON.parse(raw || '{}');
    } catch {
      res.status(400).json({ erro: 'Requisição inválida.' });
      return;
    }

    if (body.acao === 'identificar') {
      const cnpj = soDigitos(body.cnpj);
      if (!cnpjValido(cnpj)) {
        res.json({ erro: 'CNPJ inválido. Verifique e tente novamente.' });
        return;
      }
      const raiz = cnpj.slice(0, 8);
      let supabase;
      try { supabase = getClient(); } catch {
        res.json({ erro: 'Portal temporariamente indisponível.' });
        return;
      }
      const { data: convites, error } = await supabase.from('fracionado_convites')
        .select('id,token,transportadora,campanha,canal,modalidade,origem,origens,status,expira_em,enviado_em,qtd_envios,cnpj_raizes')
        .eq('grupo_token', grupo_token)
        .order('created_at');
      if (error || !convites?.length) {
        res.json({ erro: 'Grupo não encontrado ou sem convites.' });
        return;
      }
      // Valida CNPJ: se algum convite tem cnpj_raizes, o CNPJ informado precisa bater com pelo menos um.
      const temRestricao = convites.some((cv) => cv.cnpj_raizes?.length > 0);
      if (temRestricao && !convites.some((cv) => !cv.cnpj_raizes?.length || cv.cnpj_raizes.includes(raiz))) {
        res.json({ erro: 'CNPJ não autorizado para esta transportadora. Verifique o CNPJ e tente novamente.' });
        return;
      }
      res.json({
        convites: convites.map(({ cnpj_raizes: _, ...cv }) => cv),
        cnpj_fmt: fmtCnpj(cnpj),
      });
      return;
    }

    res.status(400).json({ erro: 'Ação desconhecida.' });
    return;
  }

  res.status(405).end();
}
