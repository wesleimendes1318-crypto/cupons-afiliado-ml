-- 10/12/2026: redução de custo de IO do banco (Disk IO Balance em 77% nas
-- últimas 24h no painel do Supabase). Só cadência/volume, sem mudança de
-- schema nem de regra de produto:
--   * avaliacoes-ofertas: rebuild completo do mapa de avaliações a cada
--     15 min -> 30 min (a função apaga e reconstrói a tabela inteira;
--     média de 4,3 s por chamada). O guarda da RPC sobe para 60 min para
--     o cron novo nunca ficar "velho" para a RPC disparar rebuild inline.
--   * links-refazer: a cada 3 min -> 10 min (reparo de fundo; cada item
--     já espera 30 min antes de ser refeito).
--   * operacao-classificar: a cada 10 min -> 30 min (classificação de
--     fundo lê em_alta_catalogo/em_alta_vistos; não é caminho de cliente).

select cron.schedule('avaliacoes-ofertas', '*/30 * * * *',
  $$select public.atualizar_avaliacoes_ofertas();$$);

select cron.schedule('links-refazer', '*/10 * * * *',
  $$select public.refazer_links_fila();$$);

select cron.schedule('operacao-classificar', '7-59/30 * * * *',
  $$SELECT public.disparar_operacao('operacao?tarefa=classificar');$$);

-- Corpo idêntico ao de 20261010150000 (renomeado em 20261010200000), com o
-- guarda de frescor de 30 min -> 60 min: com o cron a cada 30 min, a RPC
-- só reconstrói inline se o cron falhar por mais de 1 hora.
create or replace function public.avaliacoes_pendentes_sem_pausa(p_token text, p_limite integer default 3)
returns table(item text, url text, origem text)
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_token is null or p_token <> (select sc.valor from public.sinc_config sc where sc.chave = 'token') then
    raise exception 'token invalido';
  end if;
  if not exists (select 1 from public.avaliacoes_ofertas where atualizado_em > now() - interval '60 minutes') then
    perform public.atualizar_avaliacoes_ofertas();
  end if;

  return query
  with cliente as (
    select public.item_do_anuncio(p.url_alvo) as item, coalesce(p.atendido_em, p.criado_em) as quando
      from public.pedidos_link p
     where p.status = 'pronto' and coalesce(p.origem, '') <> 'teste'
       and p.criado_em > now() - interval '3 hours'
    union all
    select public.item_da_oferta(o), coalesce(p.atendido_em, p.criado_em)
      from public.pedidos_link p
      cross join lateral jsonb_array_elements(
        (case when jsonb_typeof(p.analise->'outrasLojas') = 'array' then p.analise->'outrasLojas' else '[]'::jsonb end)
        || (case when jsonb_typeof(p.analise->'parecidos') = 'array' then p.analise->'parecidos' else '[]'::jsonb end)
      ) as o
     where p.status = 'pronto' and coalesce(p.origem, '') <> 'teste'
       and p.criado_em > now() - interval '3 hours'
       and coalesce(o->>'link', '') like 'https://meli.la/%'
  ), todos as (
    select c.item, 0 as prio, c.quando from cliente c
    union all
    select ao.item, ao.prio, ao.quando from public.avaliacoes_ofertas ao where ao.item is not null
    union all
    select upper(b.item), 3, b.atualizado_em from public.curadoria_brinquedos_itens b
    union all
    select upper(e.item), 4, e.atualizado_em from public.em_alta_catalogo e
     where e.atualizado_em > now() - interval '3 days'
  )
  select t.item,
         case when t.item like 'MLBP%'
              then 'https://www.mercadolivre.com.br/p/MLB' || substr(t.item, 5)
              else 'https://produto.mercadolivre.com.br/MLB-' || substr(t.item, 4) end,
         (array['cliente', 'vitrine', 'campanha', 'brinquedos', 'mais_vendidos'])[min(t.prio) + 1]
    from todos t
    left join public.avaliacoes_anuncios aa on aa.item = t.item
   where t.item ~ '^MLBP?[0-9]{6,}$'
     and (aa.item is null
          or (coalesce(aa.lido_em, '-infinity'::timestamptz) < now() - interval '7 days'
              and aa.tentado_em < now() - interval '1 day'))
   group by t.item
   order by min(t.prio), max(t.quando) desc nulls last
   limit greatest(1, least(coalesce(p_limite, 3), 5));
end $$;
revoke all on function public.avaliacoes_pendentes_sem_pausa(text, integer) from public;
grant execute on function public.avaliacoes_pendentes_sem_pausa(text, integer) to anon, authenticated;
