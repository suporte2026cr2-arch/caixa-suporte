// Dados do painel (public/index.html). Só leitura, protegido por senha (DASH_SENHA).
//   GET /api/dados?de=2026-11-01&ate=2026-11-30   com   Authorization: Bearer <DASH_SENHA>
// Devolve só números e etiquetas, como estão no Supabase. Nada de assunto, texto ou remetente.
import { timingSafeEqual } from 'node:crypto';
import { select } from '../lib/supabase.js';
import { hojeBR, somarDias } from '../lib/coleta.js';

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DIAS = 400;

function senhaConfere(recebida, certa) {
  const a = Buffer.from(String(recebida));
  const b = Buffer.from(String(certa));
  return a.length === b.length && timingSafeEqual(a, b);
}

const diasEntre = (de, ate) => Math.round((new Date(`${ate}T12:00:00Z`) - new Date(`${de}T12:00:00Z`)) / 86400_000) + 1;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const senha = process.env.DASH_SENHA;
  if (!senha) return res.status(500).json({ erro: 'Falta a variável DASH_SENHA na Vercel.' });
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ') || !senhaConfere(auth.slice(7), senha)) {
    await new Promise((r) => setTimeout(r, 800)); // freia tentativas de adivinhar a senha
    return res.status(401).json({ erro: 'Senha incorreta.' });
  }

  const params = new URL(req.url, 'http://localhost').searchParams;
  const hoje = hojeBR();
  const ate = params.get('ate') || somarDias(hoje, -1);
  const de = params.get('de') || somarDias(ate, -29);
  if (!DATA.test(de) || !DATA.test(ate) || de > ate || diasEntre(de, ate) > MAX_DIAS) {
    return res.status(400).json({ erro: `Período inválido. Use AAAA-MM-DD, de <= ate, no máximo ${MAX_DIAS} dias.` });
  }
  const faixa = `dia=gte.${de}&dia=lte.${ate}`;

  try {
    const [analise, pessoas, caixa, execucoes, responsaveis] = await Promise.all([
      select('analise_diaria', `select=*&${faixa}&order=dia`),
      select('concluidas_pessoa', `select=dia,etiqueta,nome,total,leve,moderada,complexa,status_concluido,n8n_concluido,status_retorno,lixeira2&${faixa}&order=dia`),
      select('caixa_snapshot', `select=dia,card,nome,total,premium,contato,leve,moderada,complexa,tirado_em&${faixa}&order=dia`),
      select('execucoes', 'select=id,iniciado_em,terminado_em,dia,ok,resumo&order=iniciado_em.desc&limit=20'),
      select('responsaveis', 'select=etiqueta,nome&order=nome'),
    ]);
    return res.status(200).json({ de, ate, hoje, analise, pessoas, caixa, execucoes, responsaveis });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ erro: 'Não foi possível ler o Supabase. Veja os logs da Vercel.' });
  }
}
