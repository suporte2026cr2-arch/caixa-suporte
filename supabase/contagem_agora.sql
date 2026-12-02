-- Prévia do dia (botão "Hoje" / "Contar de novo" do painel). Rode uma vez no SQL Editor do Supabase.
-- Guarda a última contagem de HOJE para não ler o Gmail de novo a cada clique, e o cache das etiquetas
-- das conversas concluídas (só as que mudaram são relidas, como na extensão do Automação).
-- NÃO é o dado oficial: a coleta da meia-noite grava o dia completo em analise_diaria, caixa_snapshot e
-- concluidas_pessoa, e apaga as prévias dos dias anteriores.
-- Só números e etiquetas: nenhum assunto, texto ou remetente.
create table if not exists contagem_agora (
  dia         date not null,
  parte       text not null,                -- caixa (foto + recebidas) ou concluidas
  dados       jsonb not null,
  contado_em  timestamptz not null default now(),
  primary key (dia, parte)
);

alter table contagem_agora enable row level security;

-- Este projeto do Supabase não libera tabelas novas sozinho: o servidor (service_role) precisa da permissão.
grant select, insert, update, delete on table contagem_agora to service_role;
