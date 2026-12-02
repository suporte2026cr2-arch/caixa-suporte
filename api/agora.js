// Prévia de HOJE, direto do Gmail (botão "Hoje" e "Contar de novo" do painel).
//   GET /api/agora?parte=caixa        foto da caixa + recebidas de hoje (rápido, ~5 s)
//   GET /api/agora?parte=concluidas   concluídas de hoje, total e por analista (lê o histórico do Gmail)
//   GET /api/agora?parte=entradas     Check de hoje: chegada e entrada na etiqueta suporte (~3 min)
//   &novo=1                           conta de novo; sem ele, devolve a última prévia salva de hoje, se houver
// Com Authorization: Bearer <DASH_SENHA>.
// A prévia fica salva em contagem_agora (para não ler o Gmail a cada clique), mas NÃO é o dado oficial:
// a coleta da meia-noite (/api/coletar) grava o dia completo nas tabelas oficiais e apaga as prévias antigas.
// Se a tabela contagem_agora não existir, funciona igual, só sem salvar.
import { select, upsert } from '../lib/supabase.js';
import { hojeBR, fotoCaixa, recebidasDoDia, concluidasDoDia } from '../lib/coleta.js';
import { conferirSenha } from '../lib/senha.js';
import { entradasDoDia } from '../lib/entradas.js';

async function lerSalvo(dia, parte) {
  try {
    const [linha] = await select('contagem_agora', `select=dados,contado_em&dia=eq.${dia}&parte=eq.${parte}`);
    return linha || null;
  } catch (err) {
    console.warn('[agora] sem prévia salva:', err.message);
    return null;
  }
}
async function salvar(dia, parte, dados, contadoEm) {
  try {
    await upsert('contagem_agora', [{ dia, parte, dados, contado_em: contadoEm }], 'dia,parte');
    return true;
  } catch (err) {
    console.warn('[agora] não salvou a prévia:', err.message);
    return false;
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await conferirSenha(req, res))) return;
  const params = new URL(req.url, 'http://localhost').searchParams;
  const parte = params.get('parte') || 'caixa';
  const novo = params.get('novo') === '1';
  if (!['caixa', 'concluidas', 'entradas'].includes(parte)) return res.status(400).json({ erro: 'Use parte=caixa, concluidas ou entradas.' });
  const dia = hojeBR();
  try {
    const salvo = await lerSalvo(dia, parte);
    if (salvo && !novo) {
      return res.status(200).json({ dia, em: salvo.contado_em, salvo: true, ...salvo.dados.resultado });
    }
    const em = new Date().toISOString();
    let resultado, cache;
    if (parte === 'entradas') {
      resultado = { entradas: await entradasDoDia(dia) };
    } else if (parte === 'caixa') {
      const responsaveis = await select('responsaveis', 'select=etiqueta,nome&order=nome');
      resultado = { caixa: await fotoCaixa(dia, responsaveis), recebidas: await recebidasDoDia(dia) };
    } else {
      const responsaveis = await select('responsaveis', 'select=etiqueta,nome&order=nome');
      cache = salvo?.dados?.cache || {}; // etiquetas já lidas hoje: só relê as conversas que mudaram
      const { diaria, porPessoa } = await concluidasDoDia(dia, responsaveis, cache);
      resultado = { concluidas: diaria, porPessoa };
    }
    const gravou = await salvar(dia, parte, { resultado, ...(cache ? { cache } : {}) }, em);
    return res.status(200).json({ dia, em, salvo: gravou, ...resultado });
  } catch (err) {
    console.error(`[agora:${parte}]`, err);
    return res.status(500).json({ erro: 'Não foi possível contar agora. Tente de novo em alguns minutos.' });
  }
}
