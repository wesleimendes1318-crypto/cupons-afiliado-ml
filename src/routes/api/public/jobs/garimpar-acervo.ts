import { createFileRoute } from "@tanstack/react-router";

import { cabeNaFaixa } from "@/lib/amigo-secreto-busca";
import { guardarNoAcervo } from "@/lib/acervo";
import { termosMaisFinos } from "@/lib/auditoria-estoque";
import { garimpoAlternativo } from "@/lib/garimpo-alternativo";
import { buscaGuiada } from "@/lib/busca-guiada";
import { chamadaAutorizada, operacaoPausada } from "@/lib/segredo-cron";

/* GARIMPO DO ACERVO (Weslei, 05/11): every 3 min (pg_cron acervo-garimpo)
   reads the NEXT page of ONE term a showcase asked for and keeps what fits the
   budget in acervo_ofertas. One read at a time, no bursts. A term stops after
   15 pages or when the catalog runs out.
   DAILY FEED (Weslei, 06/11: "diariamente deve ir alimentando anuncios em
   todas as vitrines, até mesmo nas personalizadas"): terms stay in the queue
   for DIAS_NA_FILA days after the last visit, and pg_cron acervo-reabrir
   re-opens finished ones once a day from page 0, so every showcase (the
   personalized ones included) gets its top listings re-read and new ones
   found each day. Listings not re-read age out (ACERVO_HORAS). */
const MAX_PAGINAS = 15;
const DIAS_NA_FILA = 30;

type Fila = {
  chave: string;
  termo: string;
  lido_em?: string | null;
  preco_min: number | null;
  preco_max: number | null;
  frete_a_calcular: boolean;
  pagina: number;
  cursor: number;
  variantes: string[];
};

export const Route = createFileRoute("/api/public/jobs/garimpar-acervo")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const negado = await chamadaAutorizada(request, supabaseAdmin);
        if (negado) return negado;
        if (await operacaoPausada(supabaseAdmin)) return Response.json({ ok: true, pausada: true });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const db = supabaseAdmin as any;
        /* 09/12 (auditoria continua): the queue is picked thinnest-first.
           Among the 20 least recently read terms, the one with the fewest
           fresh offers wins — a category never waits for its turn while
           another one is already full. The pace stays 1 term per tick. */
        const { data: candidatos } = (await db
          .from("acervo_garimpo")
          .select("chave,termo,preco_min,preco_max,frete_a_calcular,pagina,cursor,variantes,lido_em")
          .eq("fim", false)
          .gte("pedido_em", new Date(Date.now() - DIAS_NA_FILA * 24 * 3600_000).toISOString())
          .order("lido_em", { ascending: true, nullsFirst: true })
          .limit(20)) as { data: Array<Fila & { lido_em: string | null }> | null };
        if (!candidatos?.length) return Response.json({ ok: true, nada: true });
        const [escolhido] = await termosMaisFinos(
          db,
          candidatos.map((c) => ({ termo: c.termo, lido_em: c.lido_em ?? null })),
        );
        const data = candidatos.find((c) => c.termo === escolhido?.termo) ?? candidatos[0]!;
        if (!data) return Response.json({ ok: true, nada: true });
        const min = data.preco_min == null ? null : Number(data.preco_min);
        const max = data.preco_max == null ? null : Number(data.preco_max);
        let guardados = 0;
        let precos = 0;
        let fonte: "api" | "alternativa" | "nenhuma" = "nenhuma";
        let proximo: number | null = null;
        let variantes = data.variantes ?? [];
        try {
          const r = await buscaGuiada(
            data.termo,
            null,
            data.pagina,
            {
              buscas: [data.termo],
              precoMin: min,
              precoMax: max,
              resumo: "",
              tipoProduto: null,
              contextoUso: null,
              termosNegativos: [],
              dominiosPermitidos: [],
              marca: null,
              modelo: null,
            },
            { variantes: data.variantes ?? [], excluir: [], cursor: data.cursor, db },
          );
          const bons = r.resultados.filter((x) => cabeNaFaixa(x, min, max, data.frete_a_calcular));
          await guardarNoAcervo(db, data.termo, bons);
          guardados = bons.length;
          if (guardados) fonte = "api";
          /* 09/12 (alternativa): the search came back empty — the offers
             read is 403 and the catalog search may be too. The leg below
             restocks from the best-seller index + the live catalog read,
             without the blocked endpoints. */
          if (!guardados) {
            const alt = await garimpoAlternativo(db, data.termo, {
              precoMin: min,
              precoMax: max,
              freteACalcular: data.frete_a_calcular,
            });
            guardados = alt.guardados;
            precos = alt.precos;
            if (guardados || precos) fonte = "alternativa";
          }
          proximo = r.proximo ?? null;
          /* Page 0 (daily re-open) finds today's brands: they feed the next pages. */
          if (data.pagina === 0 && r.variantes?.length) variantes = r.variantes.slice(0, 8);
        } catch {
          proximo = data.cursor; // try the same page next time
          /* The guided search itself failed: the alternative leg still
             tries to restock this term from the index + catalog read. */
          try {
            const alt = await garimpoAlternativo(db, data.termo, {
              precoMin: min,
              precoMax: max,
              freteACalcular: data.frete_a_calcular,
            });
            guardados = alt.guardados;
            precos = alt.precos;
            if (guardados || precos) fonte = "alternativa";
          } catch {
            /* stock stays as it is; the next tick retries the term */
          }
        }
        await db
          .from("acervo_garimpo")
          .update({
            pagina: data.pagina + 1,
            cursor: proximo ?? data.cursor,
            variantes,
            fim: proximo == null || data.pagina + 1 > MAX_PAGINAS,
            lido_em: new Date().toISOString(),
          })
          .eq("chave", data.chave);
        return Response.json({ ok: true, termo: data.termo, pagina: data.pagina, guardados, precos, fonte });
      },
    },
  },
});
