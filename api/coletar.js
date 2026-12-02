// Rota chamada pelo Cron da Vercel todo dia (horário de Brasília):
//   00:05  /api/coletar                  -> recebidas, concluídas e foto da caixa
//   00:35  /api/coletar?etapa=entradas   -> Check: chegada e entrada na etiqueta suporte de cada e-mail
// Também dá para chamar à mão (mesma senha):
//   curl -H "Authorization: Bearer $CRON_SECRET" "https://SEU-PROJETO.vercel.app/api/coletar?dia=2026-11-30"
//   curl -H "Authorization: Bearer $CRON_SECRET" "https://SEU-PROJETO.vercel.app/api/coletar?etapa=entradas&dia=2026-11-30"
// Com ?dia= (reprocessar um dia), a foto da caixa só é tirada se vier também &caixa=1.
import { coletar, coletarEntradas } from '../lib/coleta.js';

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ erro: 'Não autorizado.' });
  }
  const params = new URL(req.url, 'http://localhost').searchParams;
  const dia = params.get('dia') || undefined;
  try {
    if (params.get('etapa') === 'entradas') {
      const resumo = await coletarEntradas({ dia });
      return res.status(resumo.erros.length ? 500 : 200).json({ dia: resumo.dia, erros: resumo.erros, entradas: resumo.entradas });
    }
    const caixa = !dia || params.get('caixa') === '1';
    const resumo = await coletar({ dia, caixa });
    return res.status(resumo.erros.length ? 500 : 200).json({
      dia: resumo.dia,
      erros: resumo.erros,
      recebidas: resumo.recebidas?.[0]?.recebidas,
      concluidas: resumo.concluidas?.concluidas,
      cardsCaixa: resumo.caixa?.length,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ erro: err.message });
  }
}
