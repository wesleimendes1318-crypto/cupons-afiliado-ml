import { afterEach, describe, expect, test } from "bun:test";

import { buscarNaBuscaPublica, resultadosDaBuscaPublica } from "../src/lib/busca-guiada";

/* PUBLIC SEARCH (09/12, tres-problemas): /sites/MLB/search without a token
   is the fallback when the authenticated legs come back empty (variants
   have no buy-box winner). The mapper is pure: same shields as the
   catalog (fake, type, range, floor), one card per product, cheapest
   listing wins, no invented price. */

const PAYLOAD = {
  results: [
    {
      id: "MLB100",
      title: "Echo Dot 5ª Geração Smart Speaker Alexa",
      price: 299,
      thumbnail: "http://example.com/1.jpg",
      seller: { id: 123 },
      shipping: { free_shipping: true },
      catalog_product_id: "MLB40",
      official_store_id: null,
      condition: "new",
      tags: [],
    },
    {
      id: "MLB101",
      title: "Echo Dot 5ª Geração",
      price: 279,
      seller: { id: 456 },
      shipping: { free_shipping: false },
      catalog_product_id: "MLB40",
      official_store_id: 789,
      condition: "new",
      tags: [],
    },
    {
      id: "MLB102",
      title: "Echo Dot 5ª Geração",
      price: 150,
      catalog_product_id: "MLB40",
      condition: "used",
    },
    {
      id: "MLB103",
      title: "Echo Dot 5ª Geração",
      price: 250,
      condition: "new",
    },
    {
      id: "MLB104",
      title: "Echo Dot 5ª Geração réplica",
      price: 99,
      catalog_product_id: "MLB41",
      condition: "new",
    },
    {
      id: "MLB105",
      title: "Echo Dot 5ª Geração",
      price: 350,
      catalog_product_id: "MLB42",
      condition: "new",
    },
  ],
};

describe("public search mapping", () => {
  test("one card per product, cheapest listing wins, shields apply", () => {
    const r = resultadosDaBuscaPublica(PAYLOAD, { precoMax: 300 });
    expect(r.map((x) => x.produto)).toEqual(["MLB40"]);
    const card = r[0]!;
    expect(card.item).toBe("MLB101");
    expect(card.preco).toBe(279);
    expect(card.sellerId).toBe(456);
    expect(card.freteGratis).toBe(false);
    expect(card.lojaOficial).toBe(true);
    expect(card.imagem).toBeNull();
    expect(card.url).toContain("/p/MLB40?pdp_filters=item_id%3AMLB101");
  });

  test("first listing's photo and free shipping survive when it is the cheapest", () => {
    const r = resultadosDaBuscaPublica(
      {
        results: [
          {
            id: "MLB100",
            title: "Echo Dot 5ª Geração",
            price: 279,
            thumbnail: "http://example.com/1.jpg",
            seller: { id: 123 },
            shipping: { free_shipping: true },
            catalog_product_id: "MLB40",
            condition: "new",
          },
        ],
      },
      {},
    );
    expect(r[0]).toMatchObject({
      produto: "MLB40",
      preco: 279,
      sellerId: 123,
      freteGratis: true,
      imagem: "https://example.com/1.jpg",
    });
  });

  test("empty, null and refused payloads map to no cards", () => {
    expect(resultadosDaBuscaPublica({ results: [] }, {})).toEqual([]);
    expect(resultadosDaBuscaPublica(null, {})).toEqual([]);
    expect(resultadosDaBuscaPublica({ results: undefined }, {})).toEqual([]);
  });

  test("floor drops the cheap card", () => {
    const r = resultadosDaBuscaPublica(PAYLOAD, { precoMax: 300, pisoPreco: 300 });
    expect(r).toEqual([]);
  });
});

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

describe("public search read", () => {
  test("no token in the request, at most 2 reads, refusal is just []", async () => {
    const urls: string[] = [];
    const headers: (HeadersInit | undefined)[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      urls.push(String(url));
      headers.push(init?.headers);
      if (String(url).includes("q=echo")) return { ok: true, status: 200, json: async () => PAYLOAD };
      return { ok: false, status: 403, json: async () => ({}) };
    }) as typeof fetch;
    const r = await buscarNaBuscaPublica(["echo dot 5", "echo dot", "echo"], { precoMax: 300 });
    expect(r.map((x) => x.produto)).toEqual(["MLB40"]);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("/sites/MLB/search?q=echo%20dot%205");
    /* No Authorization header on the public read: the app token is what
       the policy agent refuses there. */
    for (const h of headers) {
      const texto = JSON.stringify(h ?? {});
      expect(texto.toLowerCase()).not.toContain("authorization");
      expect(texto.toLowerCase()).not.toContain("bearer");
    }
  });

  test("both reads refused: empty, no throw", async () => {
    globalThis.fetch = (async () => ({ ok: false, status: 403, json: async () => ({}) })) as typeof fetch;
    await expect(buscarNaBuscaPublica(["echo dot 5"], {})).resolves.toEqual([]);
  });
});
