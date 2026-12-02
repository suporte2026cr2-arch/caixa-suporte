// Gmail só leitura, no servidor. Cópia da lógica de extensao/emails/gmail.js (Automação - Publicar),
// sem chrome.* e sem cache: cada execução lê o que precisa.

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailError extends Error {}

// Nome da etiqueta no formato da pesquisa do Gmail: "Suporte/Miguel" -> "suporte-miguel".
export const asSearch = (s) => s.trim().toLowerCase().replace(/[\s/]+/g, '-');

function env(name) {
  const value = process.env[name];
  if (!value) throw new GmailError(`Falta a variável de ambiente ${name}.`);
  return value;
}

// Access token a partir do refresh token (vale ~1h; renova sozinho).
let cached = null;
async function accessToken() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('GOOGLE_CLIENT_ID'),
      client_secret: env('GOOGLE_CLIENT_SECRET'),
      refresh_token: env('GOOGLE_REFRESH_TOKEN'),
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new GmailError(`Não foi possível renovar o acesso ao Gmail (${data.error || `HTTP ${res.status}`}). ` +
      'Se o refresh token expirou ou foi revogado, gere outro com "npm run token".');
  }
  cached = { token: data.access_token, exp: Date.now() + (data.expires_in || 3600) * 1000 };
  return cached.token;
}

// Ritmo: no máximo 1 pedido a cada 50 ms (20/s). threads.get custa 10 unidades: 200/s = 12.000/min,
// com folga abaixo da cota de 15.000/min por usuário. Vale para todos os pedidos, mesmo os feitos em paralelo.
let nextSlot = 0;
async function pace(gapMs = 50) {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + gapMs;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

export async function api(path, retried = false, tries = 0) {
  await pace();
  const token = await accessToken();
  let res;
  try {
    res = await fetch(API + path, { headers: { Authorization: `Bearer ${token}` } });
  } catch (err) {
    if (tries < 3) return api(path, retried, tries + 1);
    throw new GmailError(`Falha de conexão com o Gmail: ${err.message}`);
  }
  if (res.ok) return res.json();
  if (!retried && res.status === 401) {
    cached = null;
    return api(path, true, tries);
  }
  const error = (await res.json().catch(() => null))?.error;
  const detail = error?.message || '';
  const reasons = error?.errors?.map((item) => item.reason) || [];
  const rateLimited = res.status === 429 || res.status >= 500 ||
    reasons.some((r) => ['rateLimitExceeded', 'userRateLimitExceeded'].includes(r)) ||
    (reasons.includes('quotaExceeded') && /per minute/i.test(detail));
  // Cota por minuto estourada: espera o minuto virar (como a extensão). Outros limites: espera crescente.
  const porMinuto = /per minute/i.test(detail);
  if (rateLimited && tries < 6) {
    await new Promise((r) => setTimeout(r, porMinuto ? 61_000 : Math.min(2000 * 2 ** tries, 30_000)));
    return api(path, retried, tries + 1);
  }
  const fail = new GmailError(`Erro na Gmail API (HTTP ${res.status})${detail ? `: ${detail}` : ''}`);
  fail.status = res.status;
  throw fail;
}

// Quantidade de resultados de uma busca. kind 'threads' conta conversas; 'messages', mensagens.
export async function count(query, kind = 'messages') {
  let pageToken = '';
  let total = 0;
  do {
    const params = new URLSearchParams({ maxResults: '500', q: query });
    if (pageToken) params.set('pageToken', pageToken);
    const page = await api(`/${kind}?${params}`);
    total += page[kind]?.length || 0;
    pageToken = page.nextPageToken || '';
  } while (pageToken);
  return total;
}

async function listIds(query) {
  const ids = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({ maxResults: '500', q: query });
    if (pageToken) params.set('pageToken', pageToken);
    const page = await api(`/messages?${params}`);
    ids.push(...(page.messages || []).map((m) => m.id));
    pageToken = page.nextPageToken || '';
  } while (pageToken);
  return ids;
}

export async function eachHistoryRecord(params, fn) {
  let pageToken = '';
  do {
    const query = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => [v].flat().map((x) => [k, x])));
    query.set('maxResults', '500');
    if (pageToken) query.set('pageToken', pageToken);
    let page;
    try {
      page = await api(`/history?${query}`);
    } catch (err) {
      if (err.status === 404) throw new GmailError('O Gmail não guarda o histórico de etiquetas por tanto tempo (cerca de 7 dias).');
      throw err;
    }
    for (const record of page.history || []) fn(record);
    pageToken = page.nextPageToken || '';
  } while (pageToken);
}

let labelsPromise = null;
export const allLabels = () => (labelsPromise ??= api('/labels').then(({ labels = [] }) => labels));

// Conversas que ganharam alguma das etiquetas em cada dia (starts = meias-noites em ordem; o último vai até agora).
// Mesma lógica de labelAddedByDay da extensão: o começo de cada dia no histórico é o registro messageAdded da
// primeira mensagem RECEBIDA no dia. O que for etiquetado entre 00:00 e o primeiro e-mail do dia cai no dia anterior.
// Devolve, por dia, Map id da conversa -> Set dos ids das mensagens etiquetadas.
export async function labelAddedByDay(labelNames, starts) {
  const labels = await allLabels();
  const targets = labelNames.map((name) => {
    const target = labels.find((l) => asSearch(l.name) === asSearch(name));
    if (!target) throw new GmailError(`Não encontrei a etiqueta ${name} no Gmail.`);
    return target;
  });
  const sec = (d) => Math.floor(d / 1000);
  const now = Date.now();
  const bounds = starts.map(() => null);

  const dayOf = new Map();
  for (const [i, s] of starts.entries()) {
    for (const id of await listIds(`-in:sent after:${sec(s)} before:${sec(starts[i + 1] ?? now)}`)) dayOf.set(id, i);
  }

  let from = null;
  const older = await api(`/messages?${new URLSearchParams({ maxResults: '10', q: `before:${sec(starts[0]) - 86400}` })}`);
  for (const m of older.messages || []) {
    const h = BigInt((await api(`/messages/${m.id}?format=minimal`)).historyId);
    if (from === null || h < from) from = h;
  }
  if (from === null) throw new GmailError('Não achei mensagens antigas para começar a ler o histórico do Gmail.');

  await eachHistoryRecord({ startHistoryId: String(from), historyTypes: 'messageAdded' }, (record) => {
    for (const added of record.messagesAdded || []) {
      const i = dayOf.get(added.message.id);
      if (i !== undefined && bounds[i] === null) bounds[i] = BigInt(record.id);
    }
  });
  if (bounds.includes(null)) {
    const current = BigInt((await api('/profile')).historyId);
    for (let i = bounds.length - 1; i >= 0; i--) bounds[i] ??= bounds[i + 1] ?? current; // dia sem nenhum e-mail
  }

  const days = starts.map(() => new Map());
  for (const target of targets) {
    await eachHistoryRecord({ startHistoryId: String(bounds[0]), historyTypes: 'labelAdded', labelId: target.id }, (record) => {
      const id = BigInt(record.id);
      let day = -1;
      for (let i = 0; i < bounds.length; i++) if (id >= bounds[i]) day = i;
      if (day < 0) return;
      for (const added of record.labelsAdded || []) {
        // Resposta enviada herda as etiquetas da conversa: só vale a etiqueta posta numa mensagem recebida.
        if (added.message.labelIds?.includes('SENT')) continue;
        if (!added.labelIds?.includes(target.id)) continue;
        const { threadId, id: messageId } = added.message;
        if (!days[day].has(threadId)) days[day].set(threadId, new Set());
        days[day].get(threadId).add(messageId);
      }
    });
  }
  return days;
}

// Etiquetas atuais de cada conversa (forma da busca). Devolve Map id -> { messages: { idMsgRecebida: [etiquetas] },
// labels: Set (todas as etiquetas da conversa) }. Conversa apagada (404) volta vazia.
// cache (opcional, alterado aqui): { historyId, threads: { id: { messages, labels: [...] } } }. Como na extensão:
// só relê as conversas que mudaram (etiqueta posta/tirada ou mensagem nova) desde a última leitura.
export async function threadLabels(threadIds, cache) {
  const ids = [...threadIds];
  const result = new Map();
  let reler = ids;
  if (cache?.historyId && cache.threads) {
    try {
      const mudaram = new Set();
      await eachHistoryRecord({ startHistoryId: cache.historyId, historyTypes: ['labelAdded', 'labelRemoved', 'messageAdded'] }, (record) => {
        for (const c of [...(record.labelsAdded || []), ...(record.labelsRemoved || []), ...(record.messagesAdded || [])]) mudaram.add(c.message.threadId);
      });
      reler = [];
      for (const id of ids) {
        const salvo = cache.threads[id];
        if (salvo && !mudaram.has(id)) result.set(id, { messages: salvo.messages, labels: new Set(salvo.labels) });
        else reler.push(id);
      }
    } catch {
      reler = ids; // histórico expirou ou falhou: relê tudo
    }
  }
  // Marca ANTES de ler: o que mudar durante a leitura é relido na próxima vez.
  const marca = cache ? (await api('/profile')).historyId : null;
  const lidos = await threadLabelsSemCache(reler);
  for (const [id, v] of lidos) result.set(id, v);
  if (cache) {
    cache.historyId = marca;
    cache.threads = Object.fromEntries(ids.filter((id) => result.has(id))
      .map((id) => [id, { messages: result.get(id).messages, labels: [...result.get(id).labels] }]));
  }
  return result;
}

async function threadLabelsSemCache(threadIds) {
  const result = new Map();
  if (!threadIds.length) return result;
  const names = Object.fromEntries((await allLabels()).map((l) => [l.id, asSearch(l.name)]));
  await Promise.all([...threadIds].map(async (id) => {
    let thread;
    try {
      thread = await api(`/threads/${id}?format=minimal&fields=messages(id,labelIds)`);
    } catch (err) {
      if (err.status !== 404) throw err;
      thread = { messages: [] };
    }
    const msgs = thread.messages || [];
    result.set(id, {
      messages: Object.fromEntries(msgs.filter((m) => !m.labelIds?.includes('SENT'))
        .map((m) => [m.id, (m.labelIds || []).map((l) => names[l] || l)])),
      labels: new Set(msgs.flatMap((m) => m.labelIds || []).map((l) => names[l] || l)),
    });
  }));
  return result;
}
