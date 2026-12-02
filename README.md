# Caixa do Suporte

Rotina diária que guarda no Supabase os números da caixa do suporte no Gmail: a foto da caixa (tela **Caixas de entrada** da extensão) e a **Análise diária** (recebidas, concluídas, por pessoa e por classificação).

É uma cópia separada da lógica da extensão em `Automação - Publicar/extensao/emails` (`caixas.js`, `analise.js`, `gmail.js`). A extensão continua funcionando igual. **Se uma regra mudar lá, mude aqui também.**

Só números e etiquetas são guardados. Nenhum assunto, texto ou remetente de e-mail.

## Como funciona

- A Vercel chama `/api/coletar` todo dia às 03:05 UTC (00:05 em Brasília). No plano gratuito, o horário pode variar dentro da hora.
- A rotina lê o Gmail da conta do suporte com acesso **só de leitura** e grava:

| Tabela | O que guarda |
|---|---|
| `caixa_snapshot` | Foto de cada card (Suporte geral, sem dono, contato@cr2.co, cada analista): total, Premium/Prioridade, do contato, Leve/Moderada/Complexa. Gravada com o dia que terminou. |
| `analise_diaria` | Recebidas (pela chegada na caixa) e concluídas (pelo dia em que a etiqueta foi posta), total e por classificação. |
| `concluidas_pessoa` | Concluídas por analista: total, por classificação e por tipo de conclusão. |
| `responsaveis` | Lista de analistas (copie da tela Caixas de entrada). |
| `execucoes` | Registro de cada execução e dos erros. |

- **Recebidas são recalculadas por 7 dias** a cada execução, porque crescem quando e-mails de dias anteriores ganham a etiqueta suporte.
- **Limite:** o histórico de etiquetas do Gmail dura ~7 dias. Não dá para recuperar concluídas de períodos anteriores ao início da rotina.
- O "Suporte sem dono" é gravado **com** os e-mails do contato@cr2.co. Para ver sem eles, subtraia o card `suporte-contato`.

## Configuração (uma vez)

1. **Supabase:** crie o projeto e rode `supabase/schema.sql` no SQL Editor. Se o banco já existia antes da prévia de hoje, rode só `supabase/contagem_agora.sql`. Confira a lista de `responsaveis` com a da extensão.
2. **Google Cloud** (conta Google da CR2):
   - Ative a Gmail API.
   - Tela de consentimento OAuth: tipo **Interno** (Workspace). Com tipo "Externo" em modo de teste, o refresh token expira em 7 dias.
   - Credenciais > Criar ID do cliente OAuth > **App para computador**. Copie o ID e o segredo para o `.env`.
   - Confirme com quem administra o Google Workspace se esse acesso é permitido.
3. **Refresh token:** `npm run token`, abra o link e entre com a **conta do suporte**. Copie o token para o `.env`.
4. **Teste local:** `npm run teste` (calcula ontem e mostra na tela, sem gravar). Depois `npm run rodar` para gravar.
5. **Vercel:** importe o repositório `suporte2026cr2-arch/caixa-suporte` e cadastre as variáveis do `.env.example` em Settings > Environment Variables (incluindo `CRON_SECRET` e `DASH_SENHA`). O cron é criado a partir do `vercel.json` no deploy de produção.

O código fica em dois repositórios: `origin` (pessoal) e `trabalho` (`suporte2026cr2-arch`, ligado à Vercel). Para publicar: `git push trabalho main`.

## Painel de análise

A página `public/index.html` (raiz do site na Vercel) mostra os números gravados. Ela lê a rota `/api/dados`, que é só de leitura e pede a senha `DASH_SENHA`. Visual em preto e branco, com cores só nos gráficos (azul = recebidas, verde-água = concluídas, complexidade em azul claro (leve), verde (moderada) e vermelho (complexa), âmbar = sem dono), e modo claro e escuro conforme o sistema.

Cada item do menu é uma página separada, com endereço próprio (ex.: `/#equipe`):

| Página | O que mostra |
|---|---|
| **Resumo** (`#resumo`) | Caixa agora, sem dono, recebidas, concluídas e vazão (concluídas ÷ recebidas) no período, mais a complexidade (leve, moderada, complexa, sem classificação) das recebidas e concluídas. |
| **Fluxo diário** (`#fluxo`) | Recebidas × concluídas por dia e a tabela por dia. Os últimos 7 dias ficam sombreados porque as recebidas ainda podem crescer. |
| **Caixa** (`#caixa`) | Foto por card, separada em **Caixas do suporte** (geral, sem dono, contato@cr2.co) e **Analistas**, e evolução do suporte geral e do sem dono. **Contar de novo** mostra a caixa de agora e as recebidas e concluídas de hoje até o momento (veja abaixo). |
| **Equipe** (`#equipe`) | Concluídas por analista (média por dia útil, participação, complexidade, retorno, caixa e premium atuais) e mapa de calor por dia. |
| **Rotina** (`#rotina`) | Últimas execuções da coleta, com status e erros. |

No topo de todas as páginas: período (**Hoje**, Ontem, 7, 14, 30, 90 dias ou datas livres; **Hoje** mostra o painel inteiro com a contagem de agora, que não é gravada; para um dia só, use a mesma data nos dois campos), **Atualizar** e **Baixar CSV** (exporta o período; separador `;`, abre no Excel).

**Prévia de hoje** (botão **Hoje**, rota `/api/agora`): conta no Gmail o dia em curso e **salva a prévia** na tabela `contagem_agora`, para não ler o Gmail de novo a cada clique. Abrir "Hoje" mostra a última prévia salva, com o horário; **Contar de novo** atualiza. Como na extensão do Automação, a recontagem só relê as conversas concluídas que mudaram desde a última vez (~30 s em vez de ~2 min). A prévia **não é o dado oficial**: a coleta da meia-noite grava o dia completo nas tabelas oficiais e apaga as prévias dos dias anteriores. Sem a tabela `contagem_agora`, funciona igual, só sem salvar. Cada contagem gasta cota da Gmail API; evite contar várias vezes seguidas.

Para ver o visual sem dados reais: abra `/?demo=1` ou clique em "Ver com dados de exemplo" (números inventados, marcados na tela).

**Rodar no PC:** `npm run painel` e abra http://localhost:3000. Usa o `.env` (inclusive `DASH_SENHA`) e lê o mesmo Supabase.

**Configuração:** cadastre `DASH_SENHA` na Vercel (longa e aleatória) e faça um Redeploy, porque variáveis novas só valem no deploy seguinte. Compartilhe a senha só com quem pode ver os números da equipe. Ela fica guardada na aba do navegador até a aba ser fechada.

## Reprocessar um dia

```
curl -H "Authorization: Bearer $CRON_SECRET" "https://SEU-PROJETO.vercel.app/api/coletar?dia=2026-11-30"
```

Até 6 dias atrás. A foto da caixa só é tirada se vier `&caixa=1` (ela é sempre do momento atual).

## Segurança

- `.env`, refresh token e chave do Supabase nunca vão para o git nem para chat/e-mail.
- RLS ligado em todas as tabelas, sem políticas: só a chave secreta (usada pela rotina) lê e grava.
- Para cortar o acesso: revogue o app em myaccount.google.com > Segurança > Apps com acesso, na conta do suporte.
