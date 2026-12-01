// Gera o GOOGLE_REFRESH_TOKEN (acesso só de leitura ao Gmail) da conta do suporte.
// Uso: preencha GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no .env e rode "npm run token".
// Abra o link mostrado, entre com a CONTA DO SUPORTE e autorize. O token aparece aqui no terminal:
// copie para o .env e para as variáveis de ambiente da Vercel. Não envie o token por chat ou e-mail.
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = 53682;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = process.env;
if (!clientId || !clientSecret) {
  console.error('Preencha GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no .env antes.');
  process.exit(1);
}

const state = crypto.randomBytes(16).toString('hex');
const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
auth.search = new URLSearchParams({
  client_id: clientId,
  redirect_uri: REDIRECT,
  response_type: 'code',
  scope: 'https://www.googleapis.com/auth/gmail.readonly',
  access_type: 'offline',
  prompt: 'consent',
  state,
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT);
  if (url.pathname !== '/callback') return res.writeHead(404).end();
  const fail = (msg) => {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end(msg);
    console.error(msg);
    server.close();
  };
  if (url.searchParams.get('state') !== state) return fail('Resposta inválida (state diferente). Rode de novo.');
  if (url.searchParams.get('error')) return fail(`Autorização recusada: ${url.searchParams.get('error')}`);
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: url.searchParams.get('code'),
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT,
      grant_type: 'authorization_code',
    }),
  });
  const data = await tokenRes.json();
  if (!data.refresh_token) return fail(`O Google não devolveu refresh token: ${JSON.stringify(data)}`);
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Pronto. Pode fechar esta aba e voltar ao terminal.');
  console.log('\nGOOGLE_REFRESH_TOKEN=' + data.refresh_token + '\n');
  console.log('Copie a linha acima para o .env e para a Vercel. Escopo concedido:', data.scope);
  server.close();
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('Abra este link no navegador e entre com a conta do suporte:\n');
  console.log(auth.href + '\n');
});
