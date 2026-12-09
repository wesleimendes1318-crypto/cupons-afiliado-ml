-- Auditoria de valores (09/12/2026), achado M0: o histórico de "Meus preços"
-- misturava preços de vendedores diferentes do mesmo produto.
--
-- precos_vistos é um log compartilhado: registrar_produto_visto grava o preço
-- do anúncio colado em cada análise, e gravar_monitor grava as leituras do
-- anúncio acompanhado (com loja = coalesce(m.loja, 'acompanhamento')). A
-- função meus_precos devolvia preco_atual/menor_preco/ultima_leitura só do
-- anúncio acompanhado, mas o histórico de TODOS os vendedores da mesma chave
-- (MLB id). Resultado visto pelo Weslei (Omo 7 L): destaque R$ 44,50 com a
-- última leitura do gráfico em R$ 74,09, selo de menor preço errado e
-- "conferido há 2 h" incompatível com a leitura das 18:03.
--
-- A correção filtra o histórico pela loja do anúncio acompanhado, a mesma
-- que gravar_monitor grava. Resíduo conhecido: leituras de buscas do mesmo
-- vendedor e mesma chave continuam entrando (na prática, o mesmo anúncio).
-- Não aplicar direto no banco: esta migration só entra no próximo deploy.

create or replace function public.meus_precos(p_navegador uuid)
returns table (id bigint, titulo text, imagem text, loja text, link text, url text,
               preco_atual numeric, preco_pix numeric, preco_cheio numeric, parcelas jsonb,
               preco_ao_seguir numeric, preco_alvo numeric, menor_preco numeric, menor_em timestamptz,
               maior_preco numeric, disponivel boolean, ultima_leitura timestamptz,
               proxima_leitura timestamptz, seguindo_desde timestamptz, historico jsonb)
language sql
stable
security definer
set search_path to 'public'
as $$
  select m.id, m.titulo, m.imagem, m.loja, m.link, m.url, m.preco_atual, m.preco_pix, m.preco_cheio, m.parcelas,
         s.preco_ao_seguir, s.preco_alvo, m.menor_preco, m.menor_em, m.maior_preco, m.disponivel,
         m.ultima_leitura, m.proxima_leitura, s.criado_em,
         coalesce((select jsonb_agg(jsonb_build_object('p', h.preco, 'em', h.visto_em) order by h.visto_em)
                     from (select pv.preco, pv.visto_em from precos_vistos pv
                            where pv.chave = m.chave
                              and pv.loja = coalesce(m.loja, 'acompanhamento')
                              and pv.visto_em > now() - interval '90 days'
                            order by pv.visto_em desc limit 60) h), '[]'::jsonb)
    from monitor_seguidores s join monitor_precos m on m.id = s.monitor_id
   where s.navegador = p_navegador
   order by s.criado_em desc;
$$;
