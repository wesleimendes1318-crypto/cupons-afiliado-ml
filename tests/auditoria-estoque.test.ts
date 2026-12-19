import { describe, expect, test } from "bun:test";

import {
  auditarEstoque,
  categoriaDoTermo,
  estadoDaFonte,
  estadoDoTermo,
  termosMaisFinos,
} from "../src/lib/auditoria-estoque";

/* CONTINUOUS STOCK AUDIT (09/12, Weslei: "nunca ficar refem de uma fonte").
   Counts only, from the tables the site already keeps. */

describe("term classification", () => {
  test("the terms from Weslei's print land in their showcase", () => {
    expect(categoriaDoTermo("roupas masculinas")).toBe("roupas");
    expect(categoriaDoTermo("camiseta oversized masculina")).toBe("roupas");
    expect(categoriaDoTermo("tenis masculino")).toBe("calcados");
    expect(categoriaDoTermo("air fryer 5 litros")).toBe("cozinha");
    expect(categoriaDoTermo("echo dot 5")).toBe("eletronicos");
    expect(categoriaDoTermo("playstation 5")).toBe("games");
    expect(categoriaDoTermo("zzz qq nada")).toBe("outros");
  });
});

describe("term state", () => {
  const agora = Date.parse("2026-12-09T12:00:00Z");
  test("never read, stalled, thin, ok", () => {
    expect(estadoDoTermo(0, null, agora)).toBe("nunca_lido");
    expect(estadoDoTermo(20, "2026-12-08T10:00:00Z", agora)).toBe("parado");
    expect(estadoDoTermo(2, "2026-12-09T11:00:00Z", agora)).toBe("fino");
    expect(estadoDoTermo(12, "2026-12-09T11:00:00Z", agora)).toBe("ok");
  });
});

describe("source state", () => {
  test("a recent 403 beats any count; unknown origin reports sem_dados", () => {
    expect(estadoDaFonte(5, { origemConhecida: true, erro403Recente: true }).estado).toBe("parada");
    expect(estadoDaFonte(5, { origemConhecida: false, erro403Recente: false }).estado).toBe("sem_dados");
    expect(estadoDaFonte(5, { origemConhecida: true, erro403Recente: false }).estado).toBe("entregando");
    expect(estadoDaFonte(0, { origemConhecida: true, erro403Recente: false }).estado).toBe("parada");
  });
});

/* Chainable supabase-like mock: each from() returns a chain that resolves
   canned rows per table. */
function mockDb(tabelas: Record<string, unknown>, opcoes: { semOrigem?: boolean } = {}) {
  const db = {
    from: (tabela: string) => {
      const selects: string[] = [];
      const c: Record<string, (...a: unknown[]) => unknown> = {};
      c.select = (...a: unknown[]) => {
        selects.push(String(a[0] ?? ""));
        return c;
      };
      for (const m of ["gte", "order", "limit", "eq", "overlaps"]) c[m] = () => c;
      let faixa: [number, number] | null = null;
      c.range = (inicio: unknown, fim: unknown) => {
        faixa = [Number(inicio), Number(fim)];
        return c;
      };
      c.then = (ok: (v: unknown) => unknown, nao: (e: unknown) => unknown) => {
        // Without the origem column, a select asking for it fails and the
        // audit retries without it.
        if (opcoes.semOrigem && selects.some((s) => s.includes("origem")))
          return Promise.reject(new Error("column origem does not exist")).then(ok, nao);
        const rows = tabelas[tabela];
        if (tabela === "em_alta_catalogo" && Array.isArray(rows)) {
          // head count query: the mock answers it from the same rows
          return Promise.resolve({ data: rows, error: null, count: rows.length }).then(ok, nao);
        }
        const pagina =
          faixa && Array.isArray(rows) ? rows.slice(faixa[0], faixa[1] + 1) : (rows ?? []);
        return Promise.resolve({ data: pagina, error: null }).then(ok, nao);
      };
      return c;
    },
  };
  return db;
}

describe("audit", () => {
  test("thin and stalled terms, sources and categories from the tables", async () => {
    const agora = Date.parse("2026-12-09T12:00:00Z");
    const fresco = "2026-12-09T11:00:00Z";
    const db = mockDb({
      acervo_garimpo: [
        { termo: "roupas masculinas", lido_em: "2026-12-07T10:00:00Z", fim: false },
        { termo: "echo dot 5", lido_em: "2026-12-09T11:30:00Z", fim: false },
        { termo: "tenis masculino", lido_em: null, fim: false },
        { termo: "air fryer 5 litros", lido_em: "2026-12-09T11:00:00Z", fim: false },
        { termo: "velho", lido_em: "2026-12-01T00:00:00Z", fim: true },
      ],
      acervo_ofertas: [
        ...Array.from({ length: 15 }, (_, i) => ({
          produto: `MLB1${i}`,
          termos: ["echo dot 5"],
          origem: "api",
          atualizado_em: fresco,
        })),
        ...Array.from({ length: 2 }, (_, i) => ({
          produto: `MLB2${i}`,
          termos: ["air fryer 5 litros"],
          origem: "catalogo",
          atualizado_em: fresco,
        })),
      ],
      precos_robo: [
        { produto: "MLB300", origem: "extensao", lido_em: fresco },
        { produto: "MLB301", origem: "extensao", lido_em: fresco },
        { produto: "MLB302", origem: "extensao", lido_em: fresco },
      ],
      em_alta_catalogo: [
        { categoria_site: "eletronicos", categoria_ml: "MLB1051", atualizado_em: "2026-11-23T00:00:00Z" },
        { categoria_site: "eletronicos", categoria_ml: "MLB1051", atualizado_em: "2026-11-23T00:00:00Z" },
        { categoria_site: "moda", categoria_ml: "MLB1430", atualizado_em: "2026-11-23T00:00:00Z" },
      ],
      hub_recomendados: [
        { lido_em: "2026-12-09T09:00:00Z" },
        { lido_em: "2026-12-08T09:00:00Z" },
      ],
    });
    const r = await auditarEstoque(db as never, agora);
    expect(r.acervo.frescos).toBe(17);
    expect(r.fila).toEqual({ ativas: 4, finalizadas: 1 });
    const porFonte = new Map(r.fontes.map((f) => [f.fonte, f]));
    expect(porFonte.get("api")).toMatchObject({ frescos: 15, estado: "entregando" });
    expect(porFonte.get("catalogo")).toMatchObject({ frescos: 2, estado: "entregando" });
    expect(porFonte.get("extensao")).toMatchObject({ frescos: 3, estado: "entregando" });
    expect(porFonte.get("hub")).toMatchObject({ frescos: 1, estado: "entregando" });
    expect(porFonte.get("desconhecida")).toMatchObject({ frescos: 0, estado: "parada" });
    expect(r.em_alta).toMatchObject({ total: 3, frescos: 0 });
    expect(r.em_alta.ultima_atualizacao).toBe("2026-11-23T00:00:00Z");
    expect(r.termos_finos.map((t) => t.termo)).toEqual(["tenis masculino", "roupas masculinas", "air fryer 5 litros"]);
    expect(r.termos_parados.map((t) => t.termo)).toEqual(["tenis masculino", "roupas masculinas"]);
    const roupas = r.categorias.find((c) => c.id === "roupas")!;
    expect(roupas).toMatchObject({ termos: 1, frescos: 0, parados: 1 });
    expect(r.categorias.find((c) => c.id === "eletronicos")).toMatchObject({ termos: 1, frescos: 15 });
    expect(r.folhas[0]).toMatchObject({ folha: "MLB1051", categoria: "eletronicos", frescos: 0, total: 2 });
  });

  test("queue counts paginate past 1,000 rows (18/12)", async () => {
    const db = mockDb({
      acervo_garimpo: Array.from({ length: 1001 }, (_, i) => ({
        termo: `termo ${i}`,
        lido_em: "2026-12-09T11:00:00Z",
        fim: i === 1000,
      })),
      acervo_ofertas: [],
      precos_robo: [],
      em_alta_catalogo: [],
      hub_recomendados: [],
    });
    const r = await auditarEstoque(db as never, Date.parse("2026-12-09T12:00:00Z"));
    expect(r.fila).toEqual({ ativas: 1000, finalizadas: 1 });
  });

  test("without the origem column the audit still reports totals", async () => {
    const db = mockDb({
      acervo_garimpo: [{ termo: "echo dot 5", lido_em: "2026-12-09T11:00:00Z", fim: false }],
      acervo_ofertas: [{ produto: "MLB1", termos: ["echo dot 5"], atualizado_em: "2026-12-09T11:00:00Z" }],
      precos_robo: [],
      em_alta_catalogo: [],
      hub_recomendados: [],
    }, { semOrigem: true });
    const r = await auditarEstoque(db as never, Date.parse("2026-12-09T12:00:00Z"));
    expect(r.acervo.frescos).toBe(1);
    expect(r.fontes.find((f) => f.fonte === "api")?.estado).toBe("sem_dados");
  });
});

describe("thinnest-first pick", () => {
  test("fewest fresh offers wins; never-read first on a tie", async () => {
    const db = mockDb({
      acervo_ofertas: [
        { termos: ["tenis masculino"] },
        { termos: ["tenis masculino"] },
        { termos: ["tenis masculino"] },
        { termos: ["tenis masculino"] },
        { termos: ["tenis masculino"] },
      ],
    });
    const r = await termosMaisFinos(db as never, [
      { termo: "roupas masculinas", lido_em: "2026-12-08T00:00:00Z" },
      { termo: "tenis masculino", lido_em: "2026-12-09T00:00:00Z" },
      { termo: "air fryer 5 litros", lido_em: null },
    ]);
    expect(r.map((t) => t.termo)).toEqual(["air fryer 5 litros", "roupas masculinas", "tenis masculino"]);
  });

  test("a failing read keeps the candidates' order", async () => {
    const db = { from: () => { throw new Error("x"); } };
    const termos = [{ termo: "a", lido_em: null }];
    expect(await termosMaisFinos(db as never, termos)).toEqual(termos);
  });
});
