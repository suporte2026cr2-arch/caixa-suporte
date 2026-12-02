// Acesso mínimo ao Supabase pela API REST (PostgREST), com a chave secreta. Sem dependências.

function config() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Faltam SUPABASE_URL e/ou SUPABASE_SERVICE_ROLE_KEY.');
  // Chaves novas (sb_secret_...) vão só no apikey; as antigas (JWT service_role) também no Authorization.
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;
  return { base: `${url.replace(/\/$/, '')}/rest/v1`, headers };
}

async function check(res, what) {
  if (!res.ok) throw new Error(`Supabase (${what}): HTTP ${res.status} ${await res.text()}`);
  return res;
}

export async function select(table, query = 'select=*') {
  const { base, headers } = config();
  const res = await check(await fetch(`${base}/${table}?${query}`, { headers }), `ler ${table}`);
  return res.json();
}

// Insere ou atualiza pela chave (onConflict). Só as colunas enviadas são alteradas.
// Todas as linhas precisam ter as mesmas colunas.
export async function upsert(table, rows, onConflict) {
  if (!rows.length) return;
  const { base, headers } = config();
  await check(await fetch(`${base}/${table}?on_conflict=${onConflict}`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows),
  }), `gravar ${table}`);
}

export async function insert(table, row) {
  const { base, headers } = config();
  const res = await check(await fetch(`${base}/${table}`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify(row),
  }), `gravar ${table}`);
  return (await res.json())[0];
}

export async function update(table, filter, values) {
  const { base, headers } = config();
  await check(await fetch(`${base}/${table}?${filter}`, {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=minimal' },
    body: JSON.stringify(values),
  }), `atualizar ${table}`);
}

export async function remove(table, filter) {
  const { base, headers } = config();
  await check(await fetch(`${base}/${table}?${filter}`, {
    method: 'DELETE',
    headers: { ...headers, Prefer: 'return=minimal' },
  }), `apagar ${table}`);
}

// Lê todas as linhas, de 1000 em 1000 (o Supabase devolve no máximo 1000 por pedido).
export async function selectAll(table, query) {
  const todas = [];
  for (let offset = 0; ; offset += 1000) {
    const pagina = await select(table, `${query}&limit=1000&offset=${offset}`);
    todas.push(...pagina);
    if (pagina.length < 1000) return todas;
  }
}
