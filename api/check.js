// Dados da página Check do painel: quando cada e-mail chegou e quando entrou na etiqueta "suporte".
//   GET /api/check?de=2026-11-01&ate=2026-11-30   com   Authorization: Bearer <DASH_SENHA>
// Filtra pelo dia em que o e-mail entrou no suporte. Só ids do Gmail e horários.
import { selectAll } from '../lib/supabase.js';
import { hojeBR, somarDias } from '../lib/coleta.js';
import { conferirSenha } from '../lib/senha.js';

const DATA = /^\d{4}-\d{2}-\d{2}$/;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await conferirSenha(req, res))) return;
  const params = new URL(req.url, 'http://localhost').searchParams;
  const ate = params.get('ate') || somarDias(hojeBR(), -1);
  const de = params.get('de') || somarDias(ate, -6);
  if (!DATA.test(de) || !DATA.test(ate) || de > ate) return res.status(400).json({ erro: 'Período inválido. Use AAAA-MM-DD e de <= ate.' });
  try {
    const entradas = await selectAll('entradas_suporte',
      `select=message_id,thread_id,chegada,entrada_min,entrada_max,na_chegada,dia_entrada&dia_entrada=gte.${de}&dia_entrada=lte.${ate}&order=entrada_min`);
    return res.status(200).json({ de, ate, entradas });
  } catch (err) {
    console.error(err);
    const semTabela = /entradas_suporte/.test(err.message) && /PGRST205|schema cache/.test(err.message);
    return res.status(semTabela ? 503 : 500).json({ erro: semTabela
      ? 'A tabela entradas_suporte ainda não existe no Supabase. Rode supabase/entradas_suporte.sql no SQL Editor.'
      : 'Não foi possível ler o Supabase. Veja os logs da Vercel.' });
  }
}
