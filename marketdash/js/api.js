/* ====== Configuração da API ====== */
const API_URL = ((window.ENV && window.ENV.API_URL) || window.location.origin)

const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };

/* Plataformas aceitas pela API (enum) e o nome exibido na tela */
const PLAT = { META_ADS: 'Meta Ads', GOOGLE_ADS: 'Google Ads', TIKTOK: 'TikTok Ads' };

/* Cache local dos dados vindos da API (preenchido por loadAll) */
const DB = { usuario: { id: '', nome: '', email: '' }, produtos: [], campanhas: [], clientes: [], vendas: [] };

/* ====== Requisição genérica ====== */
async function request(method, path, body, params) {
  const url = new URL(API_URL + path);
  if (params) Object.entries(params).forEach(([k, v]) => { if (v) url.searchParams.set(k, v); });
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = store.get('td_token');
  if (token) headers.Authorization = 'Bearer ' + token;

  let res;
  try {
    res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw new Error('Não foi possível conectar ao servidor. Se ele estava inativo, aguarde cerca de 1 minuto e tente de novo.');
  }

  const publica = path === '/auth/login' || path === '/auth/register';
  if ((res.status === 401 || res.status === 403) && !publica) {
    logout();
    throw new Error('Sessão expirada. Entre novamente.');
  }

  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) {
    const msg = data && typeof data === 'object' ? (data.message || data.error || data.detail) : data;
    const padrao = { 400: 'Dados inválidos. Confira os campos.', 401: 'Email ou senha incorretos.', 403: 'Acesso negado.', 404: 'Não encontrado.', 409: 'Este email já está cadastrado.' };
    throw new Error(msg || padrao[res.status] || 'Erro ' + res.status);
  }
  return data;
}

/* ====== Endpoints ====== */
const API = {
  login: b => request('POST', '/auth/login', b),
  register: b => request('POST', '/auth/register', b),

  me: () => request('GET', '/users/me'),
  updateMe: b => request('PUT', '/users/me', b),
  updatePassword: b => request('PUT', '/users/me/password', b),

  products: () => request('GET', '/products'),
  createProduct: b => request('POST', '/products', b),
  updateProduct: (id, b) => request('PUT', '/products/' + id, b),
  deleteProduct: id => request('DELETE', '/products/' + id),

  campaigns: () => request('GET', '/campaign'),
  createCampaign: b => request('POST', '/campaign', b),
  updateCampaign: (id, b) => request('PATCH', '/campaign/' + id, b),
  deleteCampaign: id => request('DELETE', '/campaign/' + id),
  campaignMetrics: id => request('GET', '/campaign/' + id + '/metrics'),

  purchases: () => request('GET', '/purchases'),
  analytics: params => request('GET', '/analytics', undefined, params)
};

/* ====== Carrega tudo e converte para o formato usado pelas telas ====== */
async function loadAll() {
  const [prods, camps, compras] = await Promise.all([API.products(), API.campaigns(), API.purchases()]);
  const metricas = await Promise.all(camps.map(c => API.campaignMetrics(c.id).catch(() => null)));

  DB.produtos = prods.map(p => ({ id: p.id, nome: p.name, preco: p.price, ativo: p.active }));

  DB.campanhas = camps.map((c, i) => ({
    id: c.id, nome: c.name, plataforma: c.platform, produtoId: c.productId,
    investimento: c.investment || 0, gasto: c.campaignSpend || 0, leads: c.leadsCount || 0,
    inicio: c.startDate, fim: c.endDate, status: c.active ? 'ativa' : 'encerrada',
    seg: { min: c.segmentAgeMin, max: c.segmentAgeMax, gen: c.segmentGender, loc: c.segmentLocation, int: c.interests || [] },
    m: metricas[i]
  }));

  DB.vendas = compras.map(v => ({
    id: v.id, data: (v.purchasedAt || v.createdAt || '').slice(0, 10),
    clienteId: v.customerId, clienteNome: v.customerName,
    campanhaId: v.campaignId, campanhaNome: v.campaignName,
    valor: v.totalAmount || 0, status: v.status
  })).sort((a, b) => b.data.localeCompare(a.data));

  /* A API não tem endpoint de clientes: eles são derivados das vendas */
  const vistos = {};
  DB.vendas.forEach(v => { if (v.clienteId) vistos[v.clienteId] = { id: v.clienteId, nome: v.clienteNome || 'Sem nome' }; });
  DB.clientes = Object.values(vistos).sort((a, b) => a.nome.localeCompare(b.nome));
}