-- 10/12 (busca viva): display counts must not depend on the freshness of
-- the best-seller index. em_alta_catalogo stopped on 23/11, and the 3-day
-- window in em_alta_contagem_nos made every category read 0, so the home
-- hid the departments and the category pages showed "(0)". The live count
-- is the catalog ids per node (the page resolves them live by id through
-- the fallback); the fresh-only count stays for curation
-- (em_alta_contagem_nos, used by em-alta-catalogo.ts).
create or replace function public.em_alta_contagem_viva()
returns table(categoria_no text, total integer)
language sql stable security definer
set search_path to 'public'
as $$
  select coalesce(e.categoria_no, e.categoria_site), count(*)::int
    from public.em_alta_catalogo e
   where e.url like 'https://www.mercadolivre.com.br/p/MLB%'
     and e.categoria_no is distinct from 'fora'
   group by 1;
$$;

grant execute on function public.em_alta_contagem_viva() to anon, authenticated;
