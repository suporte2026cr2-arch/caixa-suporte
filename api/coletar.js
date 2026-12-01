// Rota chamada pelo Cron da Vercel todo dia às 03:05 UTC (00:05 em Brasília).
// Também dá para chamar à mão (mesma senha):
//   curl -H "Authorization: Bearer $CRON_SECRET" "https://SEU-PROJETO.vercel.app/api/coletar?dia=2026-11-30"
// Com ?dia= (reprocessar um dia), a foto da caixa só é tirada se vier também &caixa=1.
import { coletar } from '../lib/coleta.js';

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ erro: 'Não autorizado.' });
  }
  const params = new URL(req.url, 'http://localhost').searchParams;
  const dia = params.get('dia') || undefined;
  const caixa = !dia || params.get('caixa') === '1';
  try {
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
