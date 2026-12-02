-- Caixa do Suporte: números diários da caixa do Gmail do suporte.
-- Só números e etiquetas: nenhum assunto, texto ou remetente de e-mail é guardado.
-- Rode este arquivo uma vez no SQL Editor do Supabase.
-- RLS ligado e sem políticas: só a chave service_role (usada pela rotina na Vercel) lê e grava.

-- Analistas: cópia da lista "Responsáveis" da tela Caixas de entrada da extensão.
create table if not exists responsaveis (
  etiqueta   text primary key,            -- na forma da busca do Gmail, ex.: suporte-miguel
  nome       text not null,
  criado_em  timestamptz not null default now()
);

-- Foto da caixa no momento em que a rotina roda (cards da tela Caixas de entrada).
-- dia = o dia que acabou de terminar (rotina das 00:05 grava como "ontem").
create table if not exists caixa_snapshot (
  dia        date not null,
  card       text not null,                -- suporte-geral, suporte-sem-dono, suporte-contato ou a etiqueta do analista
  nome       text not null,
  consulta   text not null,                -- busca do Gmail usada
  total      integer not null,             -- mensagens (não conversas), como na extensão
  premium    integer,                      -- Premium/Prioridade (só analistas)
  contato    integer,                      -- enviadas por contato@cr2.co (só analistas)
  leve       integer,
  moderada   integer,
  complexa   integer,
  tirado_em  timestamptz not null default now(),
  primary key (dia, card)
);

-- Análise diária: recebidas (pela data de chegada na caixa) e concluídas (pelo dia em que a etiqueta foi posta).
-- As recebidas de um dia são recalculadas por 7 dias, porque crescem quando e-mails antigos ganham a etiqueta suporte.
create table if not exists analise_diaria (
  dia                           date primary key,
  recebidas                     integer,
  recebidas_leve                integer,
  recebidas_moderada            integer,
  recebidas_complexa            integer,
  recebidas_sem_classificacao   integer,
  recebidas_atualizado_em       timestamptz,
  concluidas                    integer,
  concluidas_leve               integer,
  concluidas_moderada           integer,
  concluidas_complexa           integer,
  concluidas_sem_classificacao  integer,
  concluidas_atualizado_em      timestamptz
);

-- Concluídas por analista no dia (conversas).
create table if not exists concluidas_pessoa (
  dia              date not null,
  etiqueta         text not null,
  nome             text not null,
  total            integer not null,
  leve             integer not null,
  moderada         integer not null,
  complexa         integer not null,
  status_concluido integer not null,
  n8n_concluido    integer not null,
  status_retorno   integer not null,
  lixeira2         integer not null,
  atualizado_em    timestamptz not null default now(),
  primary key (dia, etiqueta)
);

-- Registro de cada execução (para saber se a rotina rodou e o que falhou).
create table if not exists execucoes (
  id           bigint generated always as identity primary key,
  iniciado_em  timestamptz not null default now(),
  terminado_em timestamptz,
  dia          date,
  ok           boolean,
  resumo       jsonb
);

alter table responsaveis      enable row level security;
alter table caixa_snapshot    enable row level security;
alter table analise_diaria    enable row level security;
alter table concluidas_pessoa enable row level security;
alter table execucoes         enable row level security;

-- Projetos novos do Supabase não dão permissão automática nas tabelas criadas por SQL.
-- Só a service_role (chave secreta da rotina) recebe acesso; anon/authenticated continuam sem nada.
grant select, insert, update, delete on table
  responsaveis, caixa_snapshot, analise_diaria, concluidas_pessoa, execucoes
  to service_role;
grant usage, select on sequence execucoes_id_seq to service_role;

-- Lista padrão da extensão. CONFIRA com a lista salva na tela Caixas de entrada antes de rodar.
insert into responsaveis (etiqueta, nome) values
  ('suporte-caio', 'Caio'),
  ('suporte-miguel', 'Miguel'),
  ('suporte-ellen', 'Ellen'),
  ('suporte-jamille', 'Jamille'),
  ('suporte-julyany', 'Julyany'),
  ('suporte-marcus', 'Marcus'),
  ('suporte-maria', 'Maria'),
  ('suporte-pedro', 'Pedro'),
  ('suporte-vinicius', 'Vinicius'),
  ('suporte-beatriz', 'Beatriz')
on conflict (etiqueta) do nothing;

-- Prévia do dia (botão Hoje do painel). Não é o dado oficial: a coleta da meia-noite grava o dia completo e apaga as prévias antigas.
create table if not exists contagem_agora (
  dia         date not null,
  parte       text not null,                -- caixa (foto + recebidas) ou concluidas
  dados       jsonb not null,
  contado_em  timestamptz not null default now(),
  primary key (dia, parte)
);

alter table contagem_agora enable row level security;
grant select, insert, update, delete on table contagem_agora to service_role;

-- Check: chegada e entrada na etiqueta suporte de cada e-mail (só ids e horários). Veja supabase/entradas_suporte.sql.
create table if not exists entradas_suporte (
  message_id    text primary key,              -- id da mensagem no Gmail (um registro por e-mail recebido)
  thread_id     text not null,                 -- id da conversa (para abrir no Gmail)
  chegada       timestamptz not null,          -- hora exata em que chegou na caixa
  entrada_min   timestamptz not null,          -- entrou no suporte depois disto...
  entrada_max   timestamptz not null,          -- ...e antes disto
  na_chegada    boolean not null,              -- já chegou com a etiqueta (filtro do Gmail)
  dia_entrada   date not null,                 -- dia (Brasília) em que entrou no suporte
  atualizado_em timestamptz not null default now()
);
create index if not exists entradas_suporte_dia on entradas_suporte (dia_entrada);

alter table entradas_suporte enable row level security;
grant select, insert, update, delete on table entradas_suporte to service_role;
