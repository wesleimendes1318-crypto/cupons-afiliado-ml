import { createFileRoute } from "@tanstack/react-router";

import { cabeNaFaixa } from "@/lib/amigo-secreto-busca";
import { guardarNoAcervo } from "@/lib/acervo";
import { termosMaisFinos } from "@/lib/auditoria-estoque";
import { garimpoAlternativo } from "@/lib/garimpo-alternativo";
import { buscaGuiada } from "@/lib/busca-guiada";
import { chamadaAutorizada, operacaoPausada, registrarExecucao } from "@/lib/segredo-cron";

/* GARIMPO DO ACERVO (Weslei, 05/11): every 3 min (pg_cron acervo-garimpo)
   reads the NEXT page of terms a showcase asked for and keeps what fits the
   budget in acervo_ofertas. A term stops after 15 pages or when the catalog
   runs out. pg_cron acervo-reabrir re-opens finished terms once a day from
   page 0, so every showcase gets its top listings re-read each day.
   Listings not re-read age out (ACERVO_HORAS).

   18/12 repair: active terms are no longer permanently excluded merely
   because pedido_em is over 30 days old, and a tick that stores nothing
   tries up to three thinnest candidates instead of wasting the whole
   3-minute slot on one zero-yield term. Successful ticks still stop after
   the first productive term, preserving the one-read-at-a-time pace. */
const MAX_PAGINAS = 15;
const MAX_TERMOS_SEM_RESULTADO = 3;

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

        const resumo = await registrarExecucao(db, "acervo_garimpo", async () => {
          /* Self-healing daily reopen: the pg_cron function excluded terms
             whose pedido_em was over 30 days old, so finished showcase
             terms could stay finished forever. The job itself reopens
             finished terms not read for 20h and refreshes pedido_em. */
          await db
            .from("acervo_garimpo")
            .update({
              fim: false,
              pagina: 0,
              cursor: 0,
              pedido_em: new Date().toISOString(),
            })
            .eq("fim", true)
            .lt("lido_em", new Date(Date.now() - 20 * 3600_000).toISOString());

          /* The queue is picked thinnest-first. Among the 20 least recently
             read active terms, fewest fresh offers wins. */
          const { data: candidatos } = (await db
            .from("acervo_garimpo")
            .select("chave,termo,preco_min,preco_max,frete_a_calcular,pagina,cursor,variantes,lido_em")
            .eq("fim", false)
            .order("lido_em", { ascending: true, nullsFirst: true })
            .limit(20)) as { data: Array<Fila & { lido_em: string | null }> | null };
          if (!candidatos?.length) return { ok: true, nada: true };

          const ordenados = await termosMaisFinos(
            db,
            candidatos.map((c) => ({ termo: c.termo, lido_em: c.lido_em ?? null })),
          );
          const porTermo = new Map(candidatos.map((c) => [c.termo, c]));
          const fila = ordenados
            .map((c) => porTermo.get(c.termo))
            .filter((c): c is Fila & { lido_em: string | null } => c != null)
            .slice(0, MAX_TERMOS_SEM_RESULTADO);

          const tentativas: Array<Record<string, unknown>> = [];
          for (const data of fila) {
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
              const bons = r.resultados.filter((x) =>
                cabeNaFaixa(x, min, max, data.frete_a_calcular),
              );
              await guardarNoAcervo(db, data.termo, bons);
              guardados = bons.length;
              if (guardados) fonte = "api";
              /* The search came back empty: the alternative leg restocks
                 from the best-seller index + live catalog read, without
                 the blocked offers/search endpoints. */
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
              if (data.pagina === 0 && r.variantes?.length) variantes = r.variantes.slice(0, 8);
            } catch {
              proximo = data.cursor; // try the same page next time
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
                /* stock stays as it is; the next candidate/tick retries */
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
            tentativas.push({
              termo: data.termo,
              pagina: data.pagina,
              guardados,
              precos,
              fonte,
            });
            if (guardados || precos) break;
          }

          const ultima = tentativas[tentativas.length - 1] ?? {};
          return {
            ok: true,
            termo: ultima["termo"] ?? null,
            pagina: ultima["pagina"] ?? null,
            guardados: tentativas.reduce((n, t) => n + Number(t["guardados"] ?? 0), 0),
            precos: tentativas.reduce((n, t) => n + Number(t["precos"] ?? 0), 0),
            fonte: ultima["fonte"] ?? "nenhuma",
            tentativas,
          };
        });

        return Response.json(resumo);
      },
    },
  },
});
