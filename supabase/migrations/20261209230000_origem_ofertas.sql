-- 09/12 (auditoria continua, Weslei: "nunca ficar refem de uma fonte"):
-- every offer names the source that read it, so the audit can say which
-- source is delivering and which stopped. Old rows keep "desconhecida".
-- The audit reads origem only when the column exists, so this migration
-- is safe to apply late: before it, the per-source split reports
-- "sem_dados" and the totals still show. Apply in the Supabase SQL
-- editor; the Lovable deploy does not apply migrations.
alter table public.acervo_ofertas add column if not exists origem text not null default 'desconhecida';
alter table public.precos_robo add column if not exists origem text not null default 'desconhecida';

-- acervo_guardar: stores the origem the writer sends (server: "api" or
-- "catalogo"); rows without it keep "desconhecida". Extra JSON keys are
-- ignored by the old version, so the server can send origem before this
-- is applied.
create or replace function public.acervo_guardar(p_linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.acervo_ofertas as a
    (produto, item, nome, imagem, foto, preco, frete_gratis, internacional, loja_oficial, url, termos, origem, atualizado_em)
  select x.produto, x.item, left(x.nome, 160), x.imagem, x.foto, x.preco, x.frete_gratis,
         coalesce(x.internacional, false), coalesce(x.loja_oficial, false), x.url, coalesce(x.termos, '{}'),
         coalesce(nullif(x.origem, ''), 'desconhecida'), now()
  from jsonb_to_recordset(p_linhas) as x(produto text, item text, nome text, imagem text, foto text, preco numeric,
       frete_gratis boolean, internacional boolean, loja_oficial boolean, url text, termos text[], origem text)
  where x.produto ~ '^MLB[0-9]+$' and x.item ~ '^MLB[0-9]+$' and x.preco > 0 and x.frete_gratis is not null
  on conflict (produto) do update set
    item = excluded.item, nome = excluded.nome, imagem = excluded.imagem, foto = excluded.foto,
    preco = excluded.preco, frete_gratis = excluded.frete_gratis, internacional = excluded.internacional,
    loja_oficial = excluded.loja_oficial, url = excluded.url, atualizado_em = now(),
    origem = excluded.origem,
    termos = (select array(select distinct t from unnest(a.termos || excluded.termos) t limit 20));
  get diagnostics n = row_count;
  return n;
end $$;

-- robo_acervo_guardar: the extension's wrapper stamps its own rows
-- "extensao" (the extension sends no origem; the RPC knows its caller).
create or replace function public.robo_acervo_guardar(p_token text, p_linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if p_token is null or p_token <> (select valor from public.sinc_config where chave = 'token') then
    raise exception 'token invalido';
  end if;
  if jsonb_typeof(p_linhas) <> 'array' then return 0; end if;
  select coalesce(jsonb_agg(x || '{"origem":"extensao"}'::jsonb), '[]'::jsonb) into v
    from (select x from jsonb_array_elements(p_linhas) x limit 60) s
   where (x->>'preco') ~ '^[0-9]+(\.[0-9]+)?$'
     and (x->>'preco')::numeric between 1 and 50000
     and coalesce((x->>'internacional')::boolean, false) = false
     and (x->>'frete_gratis') = 'true'
     and (x->>'url') ~ '^https://(www|produto)\.mercadolivre\.com\.br/'
     and length(coalesce(x->>'nome', '')) >= 6;
  return public.acervo_guardar(v);
end $$;
revoke all on function public.robo_acervo_guardar(text, jsonb) from public;
grant execute on function public.robo_acervo_guardar(text, jsonb) to anon, authenticated;

-- robo_precos_gravar_v2: the extension's price writes stamp "extensao".
create or replace function public.robo_precos_gravar_v2(p_token text, p_linhas jsonb)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare n integer;
begin
  if p_token is null or p_token <> (select valor from public.sinc_config where chave = 'token') then
    raise exception 'token invalido';
  end if;
  insert into public.precos_robo as p (produto, item, preco, loja_oficial, internacional, sem_vendedor, origem, lido_em)
  select x.produto,
         case when x.item ~ '^MLB[0-9]+$' and x.preco > 0 and x.preco < 10000000 then x.item end,
         case when x.item ~ '^MLB[0-9]+$' and x.preco > 0 and x.preco < 10000000 then x.preco end,
         coalesce(x.loja_oficial, false), coalesce(x.internacional, false),
         coalesce(x.sem_vendedor, false) and not coalesce(x.item ~ '^MLB[0-9]+$' and x.preco > 0, false),
         'extensao', now()
    from jsonb_to_recordset(case when jsonb_typeof(p_linhas) = 'array' then p_linhas else '[]'::jsonb end)
         as x(produto text, item text, preco numeric, loja_oficial boolean, internacional boolean, sem_vendedor boolean)
   where x.produto ~ '^MLB[0-9]+$'
   limit 20
  on conflict (produto) do update set
    item = excluded.item, preco = excluded.preco, loja_oficial = excluded.loja_oficial,
    internacional = excluded.internacional, sem_vendedor = excluded.sem_vendedor, origem = excluded.origem, lido_em = now();
  get diagnostics n = row_count;

  update public.em_alta_catalogo e
     set preco = r.preco,
         item = r.item,
         url = 'https://www.mercadolivre.com.br/p/' || r.produto || '?pdp_filters=item_id%3A' || r.item,
         frete_gratis = case when e.item = r.item then e.frete_gratis end,
         loja_oficial = r.loja_oficial,
         atualizado_em = now()
    from public.precos_robo r
   where r.produto = e.produto and r.lido_em > now() - interval '1 minute'
     and r.preco is not null and not r.internacional;
  return n;
end $function$;
revoke all on function public.robo_precos_gravar_v2(text, jsonb) from public;
grant execute on function public.robo_precos_gravar_v2(text, jsonb) to anon, authenticated;
