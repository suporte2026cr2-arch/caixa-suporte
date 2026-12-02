-- Check: quando cada e-mail chegou e quando entrou na etiqueta "suporte". Rode uma vez no SQL Editor do Supabase.
-- O Gmail não guarda a hora em que a etiqueta é posta: entrada_min..entrada_max é a faixa estimada pela ordem do
-- histórico (veja lib/entradas.js). Gravado todo dia pela coleta (etapa entradas), porque o histórico dura ~7 dias.
-- Só ids do Gmail e horários: nenhum assunto, texto ou remetente.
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

-- Este projeto do Supabase não libera tabelas novas sozinho: o servidor (service_role) precisa da permissão.
grant select, insert, update, delete on table entradas_suporte to service_role;
