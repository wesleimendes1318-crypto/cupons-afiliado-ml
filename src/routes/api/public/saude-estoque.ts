import { createFileRoute } from "@tanstack/react-router";

import { auditarEstoque } from "@/lib/auditoria-estoque";

/* HEALTH SIGNAL (Weslei, 09/12, permanent order: "nunca ficar refem de uma
   fonte"): fresh stock per category and per source, thin and stalled
   terms, which source stopped delivering. Public, counts only — no
   secrets, no user data, nothing that identifies a listing beyond a
   count. Memoized 5 min in memory so a check costs one audit, not one
   per visitor. */
let memo: { em: number; r: unknown } | null = null;

export const Route = createFileRoute("/api/public/saude-estoque")({
  server: {
    handlers: {
      GET: async () => {
        try {
          if (memo && Date.now() - memo.em < 5 * 60_000) return Response.json(memo.r);
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const r = await auditarEstoque(supabaseAdmin as any);
          memo = { em: Date.now(), r };
          return Response.json(r);
        } catch {
          return Response.json({ ok: false, erro: "auditoria indisponivel" }, { status: 503 });
        }
      },
    },
  },
});
