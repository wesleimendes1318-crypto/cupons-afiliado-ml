/* 10/12/2026 (categorias zeradas): em_alta_por_no ainda filtrava
   atualizado_em > now() - interval '3 days', mas em_alta_catalogo parou em
   23/11/2026 — a lista voltava [] para todo nó enquanto a contagem viva
   (em_alta_contagem_viva, sem janela, migration 20261210000000) contava os
   mesmos nós. A página de categoria lia a lista e mostrava (0) em Roupas e
   agasalhos (39 no índice), Tênis (174), Pet shop (148) e todas as outras
   folhas; Desumidificadores só escapava porque o fallback vivo enchia a
   página. Só sai a linha da janela: assinatura, colunas, ordem e grants
   ficam exatamente como na migration 20261027010000. A janela continua em
   em_alta_contagem_nos, usada pela curadoria. */
create or replace function public.em_alta_por_no(p_nos text[], p_limite integer default 5000)
returns table(produto text, categoria_site text, categoria_no text, confianca_categoria text, posicao integer, nome text, imagem text, imagem2 text, preco numeric, frete_gratis boolean, loja_oficial boolean, url text, atualizado_em timestamptz, origem text, busca text)
language sql stable security definer set search_path to 'public' as $$
  select e.produto, e.categoria_site, coalesce(e.categoria_no, e.categoria_site), e.confianca_categoria,
         e.posicao, e.nome, e.imagem, e.imagem2, e.preco, e.frete_gratis, e.loja_oficial, e.url,
         e.atualizado_em, coalesce(e.origem, 'vendidos'), e.busca
    from public.em_alta_catalogo e
   where coalesce(e.categoria_no, e.categoria_site) = any(p_nos)
     and e.url like 'https://www.mercadolivre.com.br/p/MLB%'
   order by e.posicao nulls last, e.produto
   limit least(greatest(coalesce(p_limite, 5000), 1), 5000);
$$;

grant execute on function public.em_alta_por_no(text[], integer) to anon, authenticated;
