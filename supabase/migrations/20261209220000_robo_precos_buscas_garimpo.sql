-- 09/12 (alternativa): the extension's price round pulls ONE search term
-- per round from robo_precos_buscas and reads the store's own search page
-- for it (cards + prices into the acervo). The term used to come only from
-- busca_guiada rows (searches someone ran that showed unpriced products) —
-- with the catalog search blocked, those rows dry up, and terms with NO
-- catalog product at all (men's clothing: the catalog returns zero) never
-- reached the extension. Now the garimpo queue (acervo_garimpo, 620 terms,
-- the daily feed's own list) is the second source, least recently read
-- first, only terms not read in 6 h. Same 6 h guard the extension already
-- keeps per term; the searched-term source keeps priority.
create or replace function public.robo_precos_buscas(p_token text, p_pular text[] default '{}')
returns table(termo text, produtos text[])
language plpgsql security definer set search_path to 'public' as $function$
begin
  if p_token is null or p_token <> (select valor from public.sinc_config where chave = 'token') then
    raise exception 'token invalido';
  end if;
  return query
  with b as (
    select split_part(g.chave, '|', 3) as termo, g.criado_em, r->>'produto' as produto
      from public.busca_guiada g, jsonb_array_elements(g.resposta->'resultados') r
     where g.criado_em > now() - interval '24 hours'
       and r->>'preco' is null and r->>'produto' ~ '^MLB[0-9]+$'
       and split_part(g.chave, '|', 3) <> ''
       and not (split_part(g.chave, '|', 3) = any(coalesce(p_pular, '{}')))
  ), buscados as (
    select b.termo, array_agg(distinct b.produto) as produtos, 0 as prio, max(b.criado_em) as em
      from b
     where not exists (select 1 from public.precos_robo p
                        where p.produto = b.produto and p.lido_em > now() - interval '10 hours')
     group by b.termo
  ), garimpo as (
    select a.termo, '{}'::text[] as produtos, 1 as prio, a.lido_em as em
      from public.acervo_garimpo a
     where a.fim = false
       and (a.lido_em is null or a.lido_em < now() - interval '6 hours')
       and a.termo <> ''
       and not (a.termo = any(coalesce(p_pular, '{}')))
  )
  select x.termo, x.produtos
    from (select * from buscados union all select * from garimpo) x
   order by x.prio, x.em desc nulls last
   limit 1;
end $function$;
revoke all on function public.robo_precos_buscas(text, text[]) from public;
grant execute on function public.robo_precos_buscas(text, text[]) to anon, authenticated;
