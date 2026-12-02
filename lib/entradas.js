// Check: quando cada e-mail chegou e quando entrou na etiqueta "suporte".
//
// O Gmail NÃO guarda a hora em que uma etiqueta é posta; o histórico só guarda a ORDEM das mudanças (e só ~7 dias).
// Para estimar, usamos as mensagens que chegaram na caixa como "relógio": cada mensagem nova tem hora exata
// (internalDate) e uma posição no histórico. A etiqueta foi posta DEPOIS da última mensagem que chegou antes dela
// e ANTES da primeira que chegou depois. Daí a faixa entrada_min..entrada_max (em geral, poucos minutos).
// Mesma ideia de labelAddedByDay (extensão do Automação): o dia da entrada é o da última mensagem antes dela.
//
// Só e-mails RECEBIDOS (resposta enviada herda as etiquetas da conversa e não conta), um registro por mensagem.
// Se a mensagem já chegou com a etiqueta (filtro do Gmail), entrada = chegada e na_chegada = true.
// Guarda só ids do Gmail e horários: nada de assunto, texto ou remetente.
import { api, asSearch, allLabels, eachHistoryRecord, GmailError } from './gmail.js';

const TZ = '-03:00';
const meiaNoite = (dia) => new Date(`${dia}T00:00:00${TZ}`).getTime();
const diaBR = (ms) => new Date(ms - 3 * 3600_000).toISOString().slice(0, 10);
const proximoDia = (dia) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

export async function entradasDoDia(dia) {
  const t0 = Date.now(), marca = (f) => process.env.DEBUG_ENTRADAS && console.log(`[entradas] ${f}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const ini = meiaNoite(dia), fim = meiaNoite(proximoDia(dia));
  const suporte = (await allLabels()).find((l) => asSearch(l.name) === 'suporte');
  if (!suporte) throw new GmailError('Não encontrei a etiqueta suporte no Gmail.');

  // Ponto de partida do histórico: uma mensagem de antes do dia anterior.
  const antigas = await api(`/messages?${new URLSearchParams({ maxResults: '10', q: `before:${Math.floor(ini / 1000) - 86400}` })}`);
  let desde = null;
  for (const m of antigas.messages || []) {
    const h = BigInt((await api(`/messages/${m.id}?format=minimal`)).historyId);
    if (desde === null || h < desde) desde = h;
  }
  if (desde === null) throw new GmailError('Não achei mensagens antigas para começar a ler o histórico do Gmail.');

  marca('início do histórico');
  // Relógio: toda mensagem que entrou na conta, na ordem do histórico.
  const relogio = []; // { h, id }
  const naChegada = new Map(); // id -> { h, threadId }: já chegou com a etiqueta suporte
  await eachHistoryRecord({ startHistoryId: String(desde), historyTypes: 'messageAdded' }, (rec) => {
    for (const { message: m } of rec.messagesAdded || []) {
      relogio.push({ h: BigInt(rec.id), id: m.id });
      if (m.labelIds?.includes(suporte.id) && !m.labelIds.includes('SENT') && !naChegada.has(m.id)) {
        naChegada.set(m.id, { h: BigInt(rec.id), threadId: m.threadId });
      }
    }
  });
  marca(`relógio (${relogio.length} mensagens)`);
  // Etiqueta posta depois (à mão ou por automação): a primeira vez que a mensagem ganhou "suporte".
  const depois = new Map(); // id -> { h, threadId }
  await eachHistoryRecord({ startHistoryId: String(desde), historyTypes: 'labelAdded', labelId: suporte.id }, (rec) => {
    for (const a of rec.labelsAdded || []) {
      if (!a.labelIds?.includes(suporte.id) || a.message.labelIds?.includes('SENT')) continue;
      if (!depois.has(a.message.id) && !naChegada.has(a.message.id)) depois.set(a.message.id, { h: BigInt(rec.id), threadId: a.message.threadId });
    }
  });

  marca(`etiquetas (${depois.size})`);
  // Hora exata de chegada (internalDate); mensagem apagada = null.
  const horas = new Map();
  const hora = async (id) => {
    if (!horas.has(id)) {
      horas.set(id, api(`/messages/${id}?format=minimal&fields=internalDate`)
        .then((m) => Number(m.internalDate))
        .catch((err) => { if (err.status === 404) return null; throw err; }));
    }
    return horas.get(id);
  };
  // Hora de uma posição do relógio; se a mensagem foi apagada, usa a vizinha na direção indicada.
  const horaEm = async (i, passo) => {
    for (; i >= 0 && i < relogio.length; i += passo) { const t = await hora(relogio[i].id); if (t != null) return t; }
    return null;
  };
  // Último índice do relógio com h <= alvo.
  const anterior = (alvo) => {
    let lo = 0, hi = relogio.length - 1, r = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (relogio[mid].h <= alvo) { r = mid; lo = mid + 1; } else hi = mid - 1; }
    return r;
  };
  // Primeiro índice do relógio cuja hora é >= t (busca binária: poucas leituras).
  const primeiroDesde = async (t) => {
    let lo = 0, hi = relogio.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; const tm = await horaEm(mid, -1); if (tm != null && tm >= t) hi = mid; else lo = mid + 1; }
    return lo;
  };
  const [iIni, iFim] = [await primeiroDesde(ini), await primeiroDesde(fim)];
  marca('limites do dia');
  const hIni = relogio[iIni]?.h ?? null, hFim = relogio[iFim]?.h ?? null;
  // Entrada no dia = depois da 1ª mensagem do dia e antes da 1ª do dia seguinte (h em [hIni, hFim)).
  const noDia = (h) => hIni !== null && h >= hIni && (hFim === null || h < hFim);

  // Lê de uma vez (em paralelo, no ritmo do gmail.js) as horas que vão ser usadas.
  const usar = new Set();
  for (const [id, { h }] of naChegada) if (noDia(h)) usar.add(id);
  for (const [id, { h }] of depois) {
    if (!noDia(h)) continue;
    const i = anterior(h);
    usar.add(id);
    if (i >= 0) usar.add(relogio[i].id);
    if (i + 1 < relogio.length) usar.add(relogio[i + 1].id);
  }
  await Promise.all([...usar].map(hora));
  marca(`horas (${horas.size} leituras)`);

  const linhas = [];
  const agora = Date.now();
  for (const [id, { h, threadId }] of naChegada) {
    if (!noDia(h)) continue;
    const chegada = await hora(id);
    if (chegada == null) continue;
    linhas.push({ message_id: id, thread_id: threadId, chegada, entrada_min: chegada, entrada_max: chegada, na_chegada: true });
  }
  for (const [id, { h, threadId }] of depois) {
    if (!noDia(h)) continue;
    const chegada = await hora(id);
    if (chegada == null) continue;
    const i = anterior(h);
    const antes = i >= 0 ? await horaEm(i, -1) : null;
    const depoisT = await horaEm(i + 1, 1);
    const min = Math.max(antes ?? chegada, chegada);
    const max = Math.max(depoisT ?? agora, min);
    linhas.push({ message_id: id, thread_id: threadId, chegada, entrada_min: min, entrada_max: max, na_chegada: false });
  }
  const iso = (ms) => new Date(ms).toISOString();
  return linhas
    .map((l) => ({ ...l, dia_entrada: diaBR(l.entrada_min), chegada: iso(l.chegada), entrada_min: iso(l.entrada_min), entrada_max: iso(l.entrada_max) }))
    .filter((l) => l.dia_entrada === dia)
    .sort((a, b) => a.entrada_min.localeCompare(b.entrada_min));
}
