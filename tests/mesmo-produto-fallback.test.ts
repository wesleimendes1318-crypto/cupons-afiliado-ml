import { afterEach, describe, expect, mock, test } from "bun:test";

/* Pin the stored-price read to empty rows. bun's mock.module is process-wide,
   so the supabaseAdmin stub of busca-modernizacao-completa.test.ts leaks into
   this file in a full `bun test` run and its leftover rows (MLB408, R$49)
   would otherwise show up here as stored prices. These tests assert the
   buy-box + public-search legs only, so the stored leg must be empty, never
   order-dependent. */
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "limit"]) q[m] = () => q;
      q.then = (ok: (v: unknown) => void) => ok({ data: [] });
      return q;
    },
  },
}));

import { candidatosDaAlternativa } from "../src/lib/mesmo-produto";

/* COMPARISON FALLBACK (09/12, tres-problemas): /products/{id}/items is 403
   for the app token, so the comparison must not die on the first catalog.
   Candidates come from the buy-box winner of the ficha already read, the
   public search by title, and fresh stored prices — all real prices, all
   recorded in the trilha. The stored-price read needs the database, so in
   these tests it degrades to "no stored prices" instead of throwing. */

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

function mockBuscaPublica(payload: object | null) {
  globalThis.fetch = (async (url: string) => {
    if (String(url).includes("/sites/MLB/search"))
      return payload
        ? { ok: true, status: 200, json: async () => payload }
        : { ok: false, status: 403, json: async () => ({}) };
    return { ok: false, status: 404, json: async () => ({}) };
  }) as typeof fetch;
}

describe("comparison fallback", () => {
  test("buy-box winner becomes a candidate with its seller and shipping", async () => {
    mockBuscaPublica(null);
    const trilha: string[] = [];
    const r = await candidatosDaAlternativa(
      "MLB40",
      "Echo Dot 5ª Geração",
      {
        item_id: "MLB100",
        price: 299,
        seller_id: 123,
        shipping: { free_shipping: true, cost: 0 },
        official_store_id: null,
      },
      false,
      trilha,
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      item: "MLB100",
      preco: 299,
      sellerId: 123,
      catalogo: "MLB40",
      freteGratis: true,
      lojaOficial: false,
    });
    expect(trilha).toEqual(["alternativa buy-box MLB100 R$299"]);
  });

  test("no winner: public search by title, filtered to this catalog", async () => {
    mockBuscaPublica({
      results: [
        {
          id: "MLB200",
          title: "Echo Dot 5ª Geração Smart Speaker",
          price: 289,
          seller: { id: 456 },
          shipping: { free_shipping: false },
          catalog_product_id: "MLB40",
          official_store_id: null,
          condition: "new",
          tags: [],
        },
        {
          id: "MLB201",
          title: "Echo Dot 4ª Geração",
          price: 199,
          seller: { id: 789 },
          shipping: { free_shipping: true },
          catalog_product_id: "MLB41",
          condition: "new",
          tags: [],
        },
      ],
    });
    const trilha: string[] = [];
    const r = await candidatosDaAlternativa("MLB40", "Echo Dot 5ª Geração", null, false, trilha);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ item: "MLB200", preco: 289, sellerId: 456, freteGratis: false });
    expect(trilha).toEqual(["alternativa busca-publica MLB200 R$289"]);
  });

  test("winner without a price and refused public search: no candidates, no throw", async () => {
    mockBuscaPublica(null);
    const trilha: string[] = [];
    const r = await candidatosDaAlternativa(
      "MLB40",
      "Echo Dot 5ª Geração",
      { item_id: "MLB100", seller_id: 123 },
      false,
      trilha,
    );
    expect(r).toEqual([]);
    expect(trilha).toEqual([]);
  });

  test("same listing in buy-box and public search: one candidate", async () => {
    mockBuscaPublica({
      results: [
        {
          id: "MLB100",
          title: "Echo Dot 5ª Geração",
          price: 299,
          seller: { id: 123 },
          shipping: { free_shipping: true },
          catalog_product_id: "MLB40",
          condition: "new",
          tags: [],
        },
      ],
    });
    const trilha: string[] = [];
    const r = await candidatosDaAlternativa(
      "MLB40",
      "Echo Dot 5ª Geração",
      { item_id: "MLB100", price: 299, seller_id: 123, shipping: { free_shipping: true } },
      false,
      trilha,
    );
    expect(r).toHaveLength(1);
    expect(trilha).toEqual(["alternativa buy-box MLB100 R$299"]);
  });
});
