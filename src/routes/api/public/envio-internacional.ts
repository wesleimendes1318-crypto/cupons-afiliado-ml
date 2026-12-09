import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { excedeuLimite, json, origemPermitida, respostaOptions } from "@/lib/public-ai-api";
import { envioDaAnalise } from "@/lib/internacional-servidor";

/* ENVIO INTERNACIONAL (01/11, Switch 2). O site manda o número do pedido; o
   servidor lê na lista OFICIAL de ofertas de cada ficha da comparação
   (/products/{id}/items, só leitura) quais anúncios vêm do exterior (tags
   "cbt_item" / "cbt_fulfillment_us") e devolve por chave da tela (colado,
   alt-i, ref-i, par-i). Nada é gravado; cache de 6 h na memória. Anúncio que
   não está na lista fica sem resposta (não afirma nada). */
/* Guarda (N5, 09/12/2026): origem + 8/min por IP (public-ai-api).
   O limitador é em memória por instância do servidor: com mais de uma
   instância o limite multiplica. Mover o limite para o banco é follow-up. */

const entradaSchema = z.object({ pedido: z.number().int().positive() });

export const Route = createFileRoute("/api/public/envio-internacional")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => respostaOptions(request),
      POST: async ({ request }) => {
          if (!origemPermitida(request))
            return json(request, { erro: "Origem da solicitação não permitida." }, 403);
          if (excedeuLimite(request, 8, "envio-int:"))
            return json(request, { erro: "Muitas solicitações. Aguarde um minuto e tente novamente." }, 429);
        let entrada: z.infer<typeof entradaSchema>;
        try {
          entrada = entradaSchema.parse(await request.json());
        } catch {
          return Response.json({ erro: "pedido inválido" }, { status: 400 });
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const db = supabaseAdmin as any;
        const { data } = (await db
          .from("pedidos_link")
          .select("analise, url_alvo")
          .eq("id", entrada.pedido)
          .maybeSingle()) as {
          data: { analise: Record<string, unknown> | null; url_alvo: string | null } | null;
        };
        if (!data?.analise) return Response.json({ envio: {} });
        const envio = await envioDaAnalise(data.analise, data.url_alvo);
        return Response.json({ envio }, { headers: { "Cache-Control": "no-store" } });
      },
    },
  },
});
