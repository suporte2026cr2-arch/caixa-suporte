// Contagem de AGORA, direto do Gmail (botão "Atualizar contagem de hoje" do painel).
//   GET /api/agora?parte=caixa        foto da caixa + recebidas de hoje (rápido, ~5 s)
//   GET /api/agora?parte=concluidas   concluídas de hoje, total e por analista (lento, ~2 min: lê o histórico do Gmail)
// Com Authorization: Bearer <DASH_SENHA>.
// Não grava nada no Supabase: o número que fica guardado é o da rotina da meia-noite (/api/coletar).
import { select } from '../lib/supabase.js';
import { hojeBR, fotoCaixa, recebidasDoDia, concluidasDoDia } from '../lib/coleta.js';
import { conferirSenha } from '../lib/senha.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await conferirSenha(req, res))) return;
  const parte = new URL(req.url, 'http://localhost').searchParams.get('parte') || 'caixa';
  if (!['caixa', 'concluidas'].includes(parte)) return res.status(400).json({ erro: 'Use parte=caixa ou parte=concluidas.' });
  const dia = hojeBR();
  try {
    const responsaveis = await select('responsaveis', 'select=etiqueta,nome&order=nome');
    if (parte === 'caixa') {
      const caixa = await fotoCaixa(dia, responsaveis);
      const recebidas = await recebidasDoDia(dia);
      return res.status(200).json({ dia, em: new Date().toISOString(), caixa, recebidas });
    }
    const { diaria, porPessoa } = await concluidasDoDia(dia, responsaveis);
    return res.status(200).json({ dia, em: new Date().toISOString(), concluidas: diaria, porPessoa });
  } catch (err) {
    console.error(`[agora:${parte}]`, err);
    return res.status(500).json({ erro: 'Não foi possível contar agora. Tente de novo em alguns minutos.' });
  }
}
