// Roda a coleta no seu PC.
//   npm run teste                    -> calcula ontem e mostra na tela, sem gravar no Supabase
//   npm run teste -- 2026-11-30      -> outro dia (até 6 dias atrás)
//   npm run rodar                    -> calcula e grava no Supabase (igual ao cron)
//   npm run rodar -- 2026-11-30 --sem-caixa
//   npm run rodar -- 2026-11-30 --entradas   -> só o Check (chegada e entrada no suporte de cada e-mail)
import { coletar, coletarEntradas } from '../lib/coleta.js';

const args = process.argv.slice(2);
const gravar = !args.includes('--sem-gravar');
const dia = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
const caixa = !args.includes('--sem-caixa');

// Sem Supabase configurado, o teste usa a lista padrão da extensão.
const PADRAO = [
  ['Caio', 'suporte-caio'], ['Miguel', 'suporte-miguel'], ['Ellen', 'suporte-ellen'], ['Jamille', 'suporte-jamille'],
  ['Julyany', 'suporte-julyany'], ['Marcus', 'suporte-marcus'], ['Maria', 'suporte-maria'], ['Pedro', 'suporte-pedro'],
  ['Vinicius', 'suporte-vinicius'], ['Beatriz', 'suporte-beatriz'],
].map(([nome, etiqueta]) => ({ nome, etiqueta }));
const responsaveis = !gravar && !process.env.SUPABASE_URL ? PADRAO : undefined;

const inicio = Date.now();
const resumo = args.includes('--entradas')
  ? await coletarEntradas({ dia, gravar })
  : await coletar({ dia, caixa, gravar, responsaveis });
if (!gravar && resumo.linhas) resumo.linhas = `${resumo.linhas.length} linhas (não mostradas)`;
console.log(JSON.stringify(resumo, null, 2));
console.log(`\n${gravar ? 'Gravado no Supabase' : 'Teste (nada gravado)'} em ${Math.round((Date.now() - inicio) / 1000)} s.` +
  (resumo.erros.length ? ` ${resumo.erros.length} erro(s).` : ''));
process.exit(resumo.erros.length ? 1 : 0);
