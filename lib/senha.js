// Senha do painel (DASH_SENHA), conferida em tempo constante. Usada por /api/dados e /api/agora.
import { timingSafeEqual } from 'node:crypto';

function igual(recebida, certa) {
  const a = Buffer.from(String(recebida));
  const b = Buffer.from(String(certa));
  return a.length === b.length && timingSafeEqual(a, b);
}

// Devolve true se pode seguir; se não, já respondeu o erro.
export async function conferirSenha(req, res) {
  const senha = process.env.DASH_SENHA;
  if (!senha) { res.status(500).json({ erro: 'Falta a variável DASH_SENHA na Vercel.' }); return false; }
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ') || !igual(auth.slice(7), senha)) {
    await new Promise((r) => setTimeout(r, 800)); // freia tentativas de adivinhar a senha
    res.status(401).json({ erro: 'Senha incorreta.' });
    return false;
  }
  return true;
}
