// Abre o painel no seu PC, lendo o Supabase com o .env:  npm run painel  ->  http://localhost:3000
// Serve public/ e a rota /api/dados (a mesma da Vercel). Só escuta em localhost.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import dados from '../api/dados.js';
import agora from '../api/agora.js';
import check from '../api/check.js';

const PORTA = Number(process.env.PORTA) || 3000;
const PUBLIC = join(import.meta.dirname, '..', 'public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const rotas = { '/api/dados': dados, '/api/agora': agora, '/api/check': check };
  if (rotas[url.pathname]) {
    // Imita o req/res da Vercel.
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); return res; };
    return rotas[url.pathname](req, res);
  }
  const caminho = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!caminho.startsWith(PUBLIC)) { res.statusCode = 403; return res.end(); }
  try {
    const corpo = await readFile(caminho);
    res.setHeader('Content-Type', TIPOS[extname(caminho)] || 'application/octet-stream');
    res.end(corpo);
  } catch {
    res.statusCode = 404;
    res.end('Não encontrado');
  }
}).listen(PORTA, '127.0.0.1', () => {
  console.log(`Painel em http://localhost:${PORTA}  (senha: DASH_SENHA do .env)`);
  if (!process.env.DASH_SENHA) console.warn('Atenção: falta DASH_SENHA no .env.');
});
