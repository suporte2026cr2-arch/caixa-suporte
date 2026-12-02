// Coleta diária. Mesmas buscas e regras das telas "Caixas de entrada" (caixas.js) e "Análise diária" (analise.js)
// da extensão em Automação - Publicar. Se mudar a regra lá, mude aqui também.
import { count, labelAddedByDay, threadLabels } from './gmail.js';
import { select, upsert, insert, update, remove } from './supabase.js';
import { entradasDoDia } from './entradas.js';

// ---- Datas no horário de Brasília (sem horário de verão desde 2019: UTC-3 fixo) ----
const TZ = '-03:00';
const meiaNoite = (dia) => new Date(`${dia}T00:00:00${TZ}`);
export const hojeBR = (agora = new Date()) => new Date(agora.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
export function somarDias(dia, n) {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const sec = (d) => Math.floor(d.getTime() / 1000);
const intervalo = (dia) => `after:${sec(meiaNoite(dia))} before:${sec(meiaNoite(somarDias(dia, 1)))}`;

// ---- Regras copiadas da extensão ----
const CLASSIFICACOES = ['Leve', 'Moderada', 'Complexa'];
const etiquetaNivel = (n) => `suporte-classificação-${n.toLowerCase()}`;
const SEM_NIVEL = CLASSIFICACOES.map((n) => `-label:${etiquetaNivel(n)}`).join(' ');
const RECEBIDAS = 'label:suporte -in:sent';
const CONCLUIDAS = ['status-concluído', 'n8n-concluído-n8n', 'status-retorno', 'lixeira2'];
const COLUNA_CONCLUSAO = {
  'status-concluído': 'status_concluido',
  'n8n-concluído-n8n': 'n8n_concluido',
  'status-retorno': 'status_retorno',
  lixeira2: 'lixeira2',
};
// Sempre fora do "Suporte sem dono" (caixas.js: FIXED_UNASSIGNED_EXCLUSIONS).
const EXCLUSOES_FIXAS = ['suporte-boanerges', 'suporte-emanuele', 'suporte-yan', 'suporte-vinicius', 'suporte-beatriz'];
const CONTATO = 'contato@cr2.co';

// ---- Foto da caixa (tela Caixas de entrada) ----
export async function fotoCaixa(dia, responsaveis) {
  const exclusoes = [...new Set([...EXCLUSOES_FIXAS, ...responsaveis.map((r) => r.etiqueta)])];
  const cards = [
    { card: 'suporte-geral', nome: 'Suporte geral', consulta: 'label:suporte label:inbox' },
    { card: 'suporte-sem-dono', nome: 'Suporte sem dono',
      consulta: `in:inbox label:suporte ${exclusoes.map((l) => `-label:${l}`).join(' ')}` },
    { card: 'suporte-contato', nome: `E-mails do ${CONTATO}`, consulta: `label:suporte label:inbox from:${CONTATO}` },
    ...responsaveis.map((r) => ({ card: r.etiqueta, nome: r.nome, consulta: `label:inbox label:${r.etiqueta}`, analista: true })),
  ];
  const tiradoEm = new Date().toISOString();
  const linhas = await Promise.all(cards.map(async ({ card, nome, consulta, analista }) => {
    const [total, premium, contato, ...niveis] = await Promise.all([
      count(consulta),
      analista ? count(`in:inbox label:${card} {label:Prioridade/2-PREMIUM label:Prioridade/3-PRIORIDADE}`) : null,
      analista ? count(`in:inbox label:${card} from:${CONTATO}`) : null,
      ...CLASSIFICACOES.map((n) => count(`${consulta} label:"Suporte/Classificação/${n}"`)),
    ]);
    return { dia, card, nome, consulta, total, premium, contato,
      leve: niveis[0], moderada: niveis[1], complexa: niveis[2], tirado_em: tiradoEm };
  }));
  return linhas;
}

// ---- Recebidas de um dia (conversas, pela data de chegada na caixa) ----
export async function recebidasDoDia(dia) {
  const filtros = [RECEBIDAS, ...CLASSIFICACOES.map((n) => `${RECEBIDAS} label:${etiquetaNivel(n)}`), `${RECEBIDAS} ${SEM_NIVEL}`];
  const [total, leve, moderada, complexa, sem] = await Promise.all(filtros.map((f) => count(`${f} ${intervalo(dia)}`, 'threads')));
  return { dia, recebidas: total, recebidas_leve: leve, recebidas_moderada: moderada, recebidas_complexa: complexa,
    recebidas_sem_classificacao: sem, recebidas_atualizado_em: new Date().toISOString() };
}

// ---- Concluídas de um dia (pelo dia em que a etiqueta de concluído foi posta) ----
// cache: opcional, para a prévia do dia (veja threadLabels em gmail.js). A coleta da meia-noite não usa.
export async function concluidasDoDia(dia, responsaveis, cache) {
  const inicio = meiaNoite(dia);
  const fim = meiaNoite(somarDias(dia, 1));
  const [doDia] = await labelAddedByDay(CONCLUIDAS, fim < Date.now() ? [inicio, fim] : [inicio]);
  const conversas = await threadLabels(doDia.keys(), cache);
  // Cada mensagem recebida concluída no dia, com as suas etiquetas; só a que ainda está concluída e é do suporte.
  const concluidas = new Map([...doDia].map(([id, msgs]) => [id, [...msgs]
    .map((m) => new Set(conversas.get(id).messages[m] || []))
    .filter((e) => e.has('suporte') && CONCLUIDAS.some((c) => e.has(c)))]));
  const doSuporte = [...concluidas.keys()].filter((id) => concluidas.get(id).length);
  const com = (ids, ...juntas) => ids.filter((id) => concluidas.get(id).some((e) => juntas.every((j) => e.has(j))));
  // Classificação é da conversa (a etiqueta pode estar em qualquer mensagem dela).
  const doNivel = (ids, n) => ids.filter((id) => conversas.get(id).labels.has(etiquetaNivel(n)));
  const semNivel = (ids) => ids.filter((id) => !CLASSIFICACOES.some((n) => conversas.get(id).labels.has(etiquetaNivel(n))));

  const agora = new Date().toISOString();
  const diaria = { dia, concluidas: doSuporte.length,
    concluidas_leve: doNivel(doSuporte, 'Leve').length,
    concluidas_moderada: doNivel(doSuporte, 'Moderada').length,
    concluidas_complexa: doNivel(doSuporte, 'Complexa').length,
    concluidas_sem_classificacao: semNivel(doSuporte).length,
    concluidas_atualizado_em: agora };
  const porPessoa = responsaveis.map(({ etiqueta, nome }) => {
    const e = etiqueta.toLowerCase();
    const ids = com(doSuporte, e);
    return { dia, etiqueta, nome, total: ids.length,
      leve: doNivel(ids, 'Leve').length, moderada: doNivel(ids, 'Moderada').length, complexa: doNivel(ids, 'Complexa').length,
      ...Object.fromEntries(CONCLUIDAS.map((c) => [COLUNA_CONCLUSAO[c], com(ids, e, c).length])),
      atualizado_em: agora };
  });
  return { diaria, porPessoa };
}

// dia: o dia das concluídas (padrão: ontem). caixa: tirar a foto da caixa agora (gravada com esse dia).
// diasRecebidas: quantos dias para trás recalcular as recebidas (crescem quando e-mails ganham a etiqueta depois).
// gravar=false: só calcula e devolve (teste sem Supabase; usa a lista padrão de responsáveis se não houver Supabase).
export async function coletar({ dia, caixa = true, diasRecebidas = 7, gravar = true, responsaveis } = {}) {
  const hoje = hojeBR();
  dia ??= somarDias(hoje, -1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia > hoje || dia < somarDias(hoje, -6)) {
    throw new Error(`Dia inválido: ${dia}. Use AAAA-MM-DD entre ${somarDias(hoje, -6)} e ${hoje} (o Gmail guarda ~7 dias de histórico).`);
  }
  responsaveis ??= await select('responsaveis', 'select=etiqueta,nome&order=nome');

  const execucao = gravar ? await insert('execucoes', { dia }) : null;
  const resumo = { dia, erros: [] };
  const etapa = async (nome, fn) => {
    try {
      await fn();
    } catch (err) {
      console.error(`[${nome}]`, err);
      resumo.erros.push(`${nome}: ${err.message}`);
    }
  };

  await etapa('recebidas', async () => {
    const dias = Array.from({ length: diasRecebidas }, (_, i) => somarDias(dia, -i)).filter((d) => d >= somarDias(hoje, -30));
    const linhas = [];
    for (const d of dias) linhas.push(await recebidasDoDia(d));
    resumo.recebidas = linhas;
    if (gravar) await upsert('analise_diaria', linhas, 'dia');
  });

  await etapa('concluidas', async () => {
    const { diaria, porPessoa } = await concluidasDoDia(dia, responsaveis);
    resumo.concluidas = diaria;
    resumo.concluidasPorPessoa = porPessoa;
    if (gravar) {
      await upsert('analise_diaria', [diaria], 'dia');
      await upsert('concluidas_pessoa', porPessoa, 'dia,etiqueta');
    }
  });

  if (caixa) {
    await etapa('caixa', async () => {
      const linhas = await fotoCaixa(dia, responsaveis);
      resumo.caixa = linhas;
      if (gravar) await upsert('caixa_snapshot', linhas, 'dia,card');
    });
  }

  // A prévia (botão Hoje do painel) só vale para o dia em curso: o dia que terminou já está gravado acima.
  // Falha aqui não conta como erro da coleta (a tabela é opcional).
  if (gravar) {
    try { await remove('contagem_agora', `dia=lt.${hoje}`); } catch (err) { console.warn('[limpeza contagem_agora]', err.message); }
  }

  if (execucao) {
    await update('execucoes', `id=eq.${execucao.id}`, {
      terminado_em: new Date().toISOString(),
      ok: resumo.erros.length === 0,
      resumo: { erros: resumo.erros, recebidas: resumo.recebidas?.[0]?.recebidas, concluidas: resumo.concluidas?.concluidas },
    });
  }
  return resumo;
}

// ---- Check: chegada e entrada na etiqueta suporte de cada e-mail (lib/entradas.js) ----
// Roda separada da coleta principal (outro horário do cron), para não somar tempo nem disputar a cota do Gmail.
export async function coletarEntradas({ dia, gravar = true } = {}) {
  const hoje = hojeBR();
  dia ??= somarDias(hoje, -1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia > hoje || dia < somarDias(hoje, -6)) {
    throw new Error(`Dia inválido: ${dia}. Use AAAA-MM-DD entre ${somarDias(hoje, -6)} e ${hoje} (o Gmail guarda ~7 dias de histórico).`);
  }
  const execucao = gravar ? await insert('execucoes', { dia }) : null;
  const resumo = { dia, etapa: 'entradas', erros: [] };
  try {
    const linhas = await entradasDoDia(dia);
    resumo.entradas = linhas.length;
    resumo.naChegada = linhas.filter((l) => l.na_chegada).length;
    if (gravar) {
      const agora = new Date().toISOString();
      for (let i = 0; i < linhas.length; i += 500) {
        await upsert('entradas_suporte', linhas.slice(i, i + 500).map((l) => ({ ...l, atualizado_em: agora })), 'message_id');
      }
    } else {
      resumo.linhas = linhas;
    }
  } catch (err) {
    console.error('[entradas]', err);
    resumo.erros.push(`entradas: ${err.message}`);
  }
  if (execucao) {
    await update('execucoes', `id=eq.${execucao.id}`, {
      terminado_em: new Date().toISOString(),
      ok: resumo.erros.length === 0,
      resumo: { etapa: 'entradas', erros: resumo.erros, entradas: resumo.entradas },
    });
  }
  return resumo;
}
