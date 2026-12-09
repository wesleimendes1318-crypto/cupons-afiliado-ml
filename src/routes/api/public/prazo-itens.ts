import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { excedeuLimite, json, origemPermitida, respostaOptions } from "@/lib/public-ai-api";
import { prazosDosItens } from "@/lib/prazo-servidor";
import { resumoDoPrazo, type ResumoEntrega } from "@/lib/prazo-entrega";

/* DATA DE ENTREGA NOS CARTÕES (05/11). Lote de até 20 anúncios + CEP; o
   servidor lê o cache de 30 min e só consulta a API oficial do que falta
   (com o freio de prazo-servidor). null = sem data confirmada: a tela diz
   "Frete e prazo no anúncio", nunca inventa. Nada é gravado sobre quem
   consulta. */
/* Guarda (N5, 09/12/2026): origem + 8/min por IP (public-ai-api).
   O limitador é em memória por instância do servidor: com mais de uma
   instância o limite multiplica. Mover o limite para o banco é follow-up. */

const entradaSchema = z.object({
  itens: z
    .array(z.string().regex(/^MLB\d{6,}$/))
    .min(1)
    .max(20),
  cep: z.string().regex(/^\d{5}-?\d{3}$/),
});

export const Route = createFileRoute("/api/public/prazo-itens")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => respostaOptions(request),
      POST: async ({ request }) => {
          if (!origemPermitida(request))
            return json(request, { erro: "Origem da solicitação não permitida." }, 403);
          if (excedeuLimite(request, 8, "prazo-itens:"))
            return json(request, { erro: "Muitas solicitações. Aguarde um minuto e tente novamente." }, 429);
        let entrada: z.infer<typeof entradaSchema>;
        try {
          entrada = entradaSchema.parse(await request.json());
        } catch {
          return Response.json({ erro: "pedido inválido" }, { status: 400 });
        }
        const porItem = await prazosDosItens(entrada.itens, entrada.cep);
        const prazos: Record<string, ResumoEntrega | null> = {};
        /* Item sem resposta (freio ligado ou API fora) fica de fora: o
           cliente não marca como "sem prazo" e pode perguntar de novo. */
        for (const it of entrada.itens)
          if (it in porItem) prazos[it] = resumoDoPrazo(porItem[it] ?? null);
        return Response.json(
          { cep: entrada.cep.replace(/\D/g, ""), prazos },
          { headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});
