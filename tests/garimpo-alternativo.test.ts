import { afterEach, describe, expect, test } from "bun:test";

import { garimpoAlternativo } from "../src/lib/garimpo-alternativo";

/* ALTERNATIVA (09/12): discovery from the best-seller index + live catalog
   read, no blocked endpoint. The fetch mock stands in for the official API:
   MLB1 has a winner with free shipping, MLB2 is a variant (no winner),
   MLB3's winner is out of budget, MLB4's winner has unknown shipping. */

const FICHAS: Record<string, object> = {
  MLB1: {
    id: "MLB1",
    name: "Echo Dot 5ª Geração",
    pictures: [{ url: "https://example.com/1.jpg" }],
    attributes: [{ id: "GTIN", value_name: "841 triple" }],
    buy_box_winner: { price: 90, item_id: "MLB100", shipping: { free_shipping: true } },
  },
  MLB2: { id: "MLB2", name: "Echo Dot 5 com Alexa", pictures: [], attributes: [], buy_box_winner: null },
  MLB3: {
    id: "MLB3",
    name: "Echo Dot 5",
    pictures: [],
    attributes: [],
    buy_box_winner: { price: 500, item_id: "MLB103" },
  },
  MLB4: {
    id: "MLB4",
    name: "Echo Dot 5ª Geração Smart Speaker",
    pictures: [],
    attributes: [],
    buy_box_winner: { price: 100, item_id: "MLB104" },
  },
};

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

function mockFetch(buscaPublica?: object) {
  globalThis.fetch = (async (url: string) => {
    if (String(url).includes("/sites/MLB/search"))
      return buscaPublica
        ? { ok: true, status: 200, json: async () => buscaPublica }
        : { ok: false, status: 403, json: async () => ({}) };
    const m = String(url).match(/\/products\/(MLB\d+)/);
    const ficha = m ? FICHAS[m[1] as string] : undefined;
    if (!ficha) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ficha };
  }) as typeof fetch;
}

/* Chainable supabase-like mock: every query method returns the chain, the
   chain resolves { data } when awaited. Which rows it resolves depends on
   the select: the seed read (nome) sees the index rows, the "current rows"
   read (frete_gratis) sees `atuais`. */
function mockDb(emAlta: object[], atuais: object[]) {
  const chamadas: { tabela: string; metodo: string; args: unknown[] }[] = [];
  const db = {
    chamadas,
    from: (tabela: string) => {
      const selects: unknown[][] = [];
      const c: Record<string, (...a: unknown[]) => unknown> = {};
      for (const m of ["ilike", "order", "limit", "in", "eq", "gte", "lte"]) {
        c[m] = (...a: unknown[]) => {
          chamadas.push({ tabela, metodo: m, args: a });
          return c;
        };
      }
      c.select = (...a: unknown[]) => {
        chamadas.push({ tabela, metodo: "select", args: a });
        selects.push(a);
        return c;
      };
      c.upsert = (...a: unknown[]) => {
        chamadas.push({ tabela, metodo: "upsert", args: a });
        return Promise.resolve({ error: null });
      };
      c.update = (...a: unknown[]) => {
        chamadas.push({ tabela, metodo: "update", args: a });
        return c;
      };
      c.then = (ok: (v: unknown) => unknown) => {
        const sel = String(selects[0]?.[0] ?? "");
        const data = sel.includes("nome") ? emAlta : tabela === "em_alta_catalogo" ? atuais : [];
        return Promise.resolve({ data, error: null }).then(ok);
      };
      return c;
    },
    rpc: async (nome: string, args: unknown) => {
      chamadas.push({ tabela: "rpc", metodo: nome, args: [args] });
      return {};
    },
  };
  return db;
}

describe("alternative feed (09/12)", () => {
  test("prices winners from the catalog read, drops variants and out-of-budget", async () => {
    mockFetch();
    const db = mockDb(
      [
        { produto: "MLB1", nome: "Echo Dot 5ª Geração", posicao: 1 },
        { produto: "MLB2", nome: "Echo Dot 5 com Alexa", posicao: 2 },
        { produto: "MLB3", nome: "Echo Dot 5", posicao: 3 },
        { produto: "MLB4", nome: "Echo Dot 5ª Geração Smart Speaker", posicao: 4 },
      ],
      [{ produto: "MLB1", item: "MLB100", frete_gratis: true }],
    );
    const r = await garimpoAlternativo(db as never, "echo dot 5", { precoMin: null, precoMax: 120, freteACalcular: true });
    expect(r).toEqual({ precos: 2, guardados: 1 });
    const upsert = db.chamadas.find((c) => c.metodo === "upsert");
    expect(upsert?.tabela).toBe("precos_robo");
    expect((upsert?.args[0] as { produto: string }[]).map((l) => l.produto)).toEqual(["MLB1", "MLB4"]);
    /* Only the row with a known shipping answer joins the strict stock. */
    const rpc = db.chamadas.find((c) => c.metodo === "acervo_guardar");
    expect(rpc).toBeDefined();
    expect(((rpc?.args[0] as { p_linhas: { produto: string }[] }).p_linhas).map((l) => l.produto)).toEqual(["MLB1"]);
    expect(((rpc?.args[0] as { p_linhas: { origem: string }[] }).p_linhas).map((l) => l.origem)).toEqual(["catalogo"]);
    /* em_alta keeps its shipping answer only when the winner is the same listing. */
    const updates = db.chamadas.filter((c) => c.metodo === "update");
    expect(updates.length).toBe(2);
    expect((updates[0]?.args[0] as { frete_gratis: boolean | null }).frete_gratis).toBe(true);
    expect((updates[1]?.args[0] as { frete_gratis: boolean | null }).frete_gratis).toBeNull();
  });

  test("normal queue term still stores unknown-shipping prices (18/12)", async () => {
    mockFetch();
    const db = mockDb(
      [
        { produto: "MLB1", nome: "Echo Dot 5ª Geração", posicao: 1 },
        { produto: "MLB4", nome: "Echo Dot 5ª Geração Smart Speaker", posicao: 4 },
      ],
      [{ produto: "MLB1", item: "MLB100", frete_gratis: true }],
    );
    const r = await garimpoAlternativo(db as never, "echo dot 5", {
      precoMin: null,
      precoMax: 120,
      freteACalcular: false,
    });
    expect(r).toEqual({ precos: 2, guardados: 1 });
    const upsert = db.chamadas.find((c) => c.metodo === "upsert");
    expect((upsert?.args[0] as { produto: string }[]).map((l) => l.produto)).toEqual([
      "MLB1",
      "MLB4",
    ]);
    const rpc = db.chamadas.find((c) => c.metodo === "acervo_guardar");
    expect(
      ((rpc?.args[0] as { p_linhas: { produto: string }[] }).p_linhas).map((l) => l.produto),
    ).toEqual(["MLB1"]);
  });

  test("no seed for the term: nothing read, nothing written", async () => {
    mockFetch();
    const db = mockDb([], []);
    const r = await garimpoAlternativo(db as never, "roupa masculina xyz", { precoMin: null, precoMax: 120 });
    expect(r).toEqual({ precos: 0, guardados: 0 });
    expect(db.chamadas.some((c) => c.metodo === "upsert")).toBe(false);
  });

  test("variant-only term: the public search restocks it (09/12, tres-problemas)", async () => {
    mockFetch({
      results: [
        {
          id: "MLB200",
          title: "Echo Dot 5 com Alexa",
          price: 100,
          seller: { id: 456 },
          shipping: { free_shipping: true },
          catalog_product_id: "MLB2",
          official_store_id: null,
          condition: "new",
          tags: [],
        },
      ],
    });
    const db = mockDb(
      [{ produto: "MLB2", nome: "Echo Dot 5 com Alexa", posicao: 2 }],
      [],
    );
    const r = await garimpoAlternativo(db as never, "echo dot 5", { precoMin: null, precoMax: 120, freteACalcular: true });
    expect(r).toEqual({ precos: 1, guardados: 1 });
    const upsert = db.chamadas.find((c) => c.metodo === "upsert");
    expect((upsert?.args[0] as { produto: string }[]).map((l) => l.produto)).toEqual(["MLB2"]);
    /* Free shipping is known from the public listing, so it joins the
       strict stock. */
    const rpc = db.chamadas.find((c) => c.metodo === "acervo_guardar");
    expect(rpc).toBeDefined();
    expect(((rpc?.args[0] as { p_linhas: { produto: string }[] }).p_linhas).map((l) => l.produto)).toEqual(["MLB2"]);
  });

  test("variant-only term and refused public search: nothing written", async () => {
    mockFetch();
    const db = mockDb(
      [{ produto: "MLB2", nome: "Echo Dot 5 com Alexa", posicao: 2 }],
      [],
    );
    const r = await garimpoAlternativo(db as never, "echo dot 5", { precoMin: null, precoMax: 120 });
    expect(r).toEqual({ precos: 0, guardados: 0 });
    expect(db.chamadas.some((c) => c.metodo === "upsert")).toBe(false);
  });
});
