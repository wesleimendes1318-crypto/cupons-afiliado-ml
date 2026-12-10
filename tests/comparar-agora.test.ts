import { test } from "node:test";
import assert from "node:assert/strict";
import { mock } from "bun:test";

import { compararAgora } from "../src/lib/comparar-agora";

/* B4-servidor (09/12): o link guardado (link_do_anuncio) só volta com o dono
   provado. O banco é falso: sinc_config traz o código dele, e o
   link_do_anuncio varia por teste. */
let LINK_DO_ANUNCIO: string | null = null;
const consulta = (tabela: string) => {
  const q: Record<string, unknown> = {};
  for (const m of [
    "select",
    "gte",
    "lte",
    "not",
    "in",
    "or",
    "order",
    "ilike",
    "limit",
    "eq",
    "contains",
    "like",
  ])
    q[m] = () => q;
  q.maybeSingle = async () => ({ data: null });
  q.single = async () => ({ data: null });
  q.then = (ok: (v: unknown) => void) =>
    ok({
      data:
        tabela === "sinc_config"
          ? [{ chave: "afiliado_meli_la_codigos", valor: "2sfJJDp" }]
          : [],
    });
  return q;
};
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: consulta,
    rpc: async (nome: string) =>
      nome === "link_do_anuncio" ? { data: LINK_DO_ANUNCIO } : { data: null },
  },
}));

/* Comparação pelo servidor sem a extensão (19/10): a lista oficial da ficha,
   com respostas da API no formato real (/products/{id} e /items). */
const FICHA = {
  name: "Ar Condicionado LG Inverter 12.000 Btus Frio",
  pictures: [{ secure_url: "https://http2.mlstatic.com/D_NQ_NP_123-O.jpg" }],
  buy_box_winner: { item_id: "MLB7811771900" },
};
const OFERTAS = {
  results: [
    {
      item_id: "MLB7811771900",
      price: 2549,
      seller_id: 1,
      condition: "new",
      official_store_id: 99,
      shipping: { free_shipping: true, cost: 0 },
    },
    {
      item_id: "MLB6199360994",
      price: 2250,
      seller_id: 2,
      condition: "new",
      shipping: { free_shipping: false, cost: 143.97 },
    },
    {
      item_id: "MLB6199322700",
      price: 2200,
      seller_id: 2,
      condition: "new",
      shipping: { free_shipping: true },
    },
    {
      item_id: "MLB5000000001",
      price: 1500,
      seller_id: 3,
      condition: "used",
      shipping: { free_shipping: true },
    },
    {
      item_id: "MLB5000000002",
      price: 2549,
      seller_id: 1,
      condition: "new",
      shipping: { free_shipping: true },
    },
  ],
};

function comApiFalsa<T>(fn: () => Promise<T>) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (entrada: RequestInfo | URL) => {
    const u = String(entrada);
    if (/\/products\/MLB\d+\/items/.test(u)) return Response.json(OFERTAS);
    if (/\/products\/MLB\d+/.test(u)) return Response.json(FICHA);
    if (/\/users\/\d+/.test(u)) return Response.json({ nickname: "LOJA" });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return fn().finally(() => {
    globalThis.fetch = original;
  });
}

test("link de catálogo sem anúncio: a oferta em destaque é a referência e as lojas vêm da lista", async () => {
  const r = await comApiFalsa(() =>
    compararAgora("https://www.mercadolivre.com.br/ar-condicionado-lg/p/MLB27727511"),
  );
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const a = r.analise as {
    preco: number;
    lojaOficial: boolean;
    modoServidor: boolean;
    referencias: { preco: number; url: string; freteGratis: boolean | null }[];
  };
  assert.equal(a.preco, 2549);
  assert.equal(a.lojaOficial, true);
  assert.equal(a.modoServidor, true);
  /* Usado fica fora; a mesma loja do colado sem preço menor fica fora; uma
     linha por loja (a mais barata dela). */
  assert.deepEqual(
    a.referencias.map((x) => x.preco),
    [2200],
  );
  assert.match(a.referencias[0]!.url, /pdp_filters=item_id%3AMLB6199322700/);
  assert.equal(a.referencias[0]!.freteGratis, true);
  /* Sem link já gerado, nenhum link é inventado: o botão gera no clique. */
  assert.equal(r.link, null);
});

test("ficha sem oferta em destaque: a mais barata da lista é a referência", async () => {
  const original = FICHA.buy_box_winner;
  (FICHA as { buy_box_winner: unknown }).buy_box_winner = null;
  try {
    const r = await comApiFalsa(() =>
      compararAgora("https://www.mercadolivre.com.br/ar-condicionado-lg/p/MLB27727511"),
    );
    assert.equal(r.ok, true);
    if (!r.ok) return;
    const a = r.analise as { preco: number; urlDaOferta: string; referencias: unknown[] };
    assert.equal(a.preco, 2200);
    assert.match(a.urlDaOferta, /item_id%3AMLB6199322700/);
    /* A loja 2 só tem outro anúncio mais caro: fica de fora; a loja 1 entra. */
    assert.equal(a.referencias.length, 1);
  } finally {
    (FICHA as { buy_box_winner: unknown }).buy_box_winner = original;
  }
});

test("sem destaque: preço muito abaixo das outras lojas não vira a referência", async () => {
  const original = FICHA.buy_box_winner;
  const ofertas = OFERTAS.results;
  (FICHA as { buy_box_winner: unknown }).buy_box_winner = null;
  /* Pedido 1000048 (18/10): R$ 1.199 numa loja sem selo contra R$ 2.250 a
     R$ 4.800 nas outras. */
  OFERTAS.results = [
    {
      item_id: "MLB7811771900",
      price: 1199,
      seller_id: 9,
      condition: "new",
      shipping: { free_shipping: true },
    },
    {
      item_id: "MLB5393406491",
      price: 2250,
      seller_id: 2,
      condition: "new",
      shipping: { free_shipping: true },
    },
    {
      item_id: "MLB6199360994",
      price: 2298,
      seller_id: 3,
      condition: "new",
      shipping: { free_shipping: false, cost: 120 },
    },
    {
      item_id: "MLB4671720659",
      price: 2799,
      seller_id: 4,
      condition: "new",
      shipping: { free_shipping: true },
    },
    {
      item_id: "MLB7631174058",
      price: 4800,
      seller_id: 5,
      condition: "new",
      shipping: { free_shipping: true },
    },
  ] as typeof OFERTAS.results;
  try {
    const r = await comApiFalsa(() =>
      compararAgora("https://www.mercadolivre.com.br/ar-condicionado-lg/p/MLB27727599"),
    );
    assert.equal(r.ok, true);
    if (!r.ok) return;
    const a = r.analise as { preco: number; referencias: { preco: number }[] };
    assert.equal(a.preco, 2250);
    /* Ficha própria: a lista de ofertas fica 5 min em memória. */
    /* A de R$ 1.199 continua na tabela (com o aviso da tela), nunca some. */
    assert.ok(a.referencias.some((x) => x.preco === 1199));
  } finally {
    (FICHA as { buy_box_winner: unknown }).buy_box_winner = original;
    OFERTAS.results = ofertas;
  }
});

test("anúncio do link fora da lista: não afirma preço, busca pelo nome", async () => {
  const r = await comApiFalsa(() =>
    compararAgora(
      "https://www.mercadolivre.com.br/ar/p/MLB27727511?pdp_filters=item_id%3AMLB9999999999",
    ),
  );
  assert.deepEqual(r, { ok: false, termo: FICHA.name, perfil: false });
});

test("link guardado de terceiro não volta como compra (B4-servidor)", async () => {
  LINK_DO_ANUNCIO = "https://meli.la/AbC123";
  try {
    const r = await comApiFalsa(() =>
      compararAgora("https://www.mercadolivre.com.br/ar-condicionado-lg/p/MLB27727511"),
    );
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.link, null);
    const a = r.analise as { referencias: { link: string | null }[] };
    assert.ok(a.referencias.every((x) => x.link === null));
  } finally {
    LINK_DO_ANUNCIO = null;
  }
});

test("link guardado dele volta como compra (B4-servidor)", async () => {
  LINK_DO_ANUNCIO = "https://meli.la/2sfJJDp";
  try {
    const r = await comApiFalsa(() =>
      compararAgora("https://www.mercadolivre.com.br/ar-condicionado-lg/p/MLB27727511"),
    );
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.link, "https://meli.la/2sfJJDp");
    const a = r.analise as { referencias: { link: string | null }[] };
    assert.equal(a.referencias[0]!.link, "https://meli.la/2sfJJDp");
  } finally {
    LINK_DO_ANUNCIO = null;
  }
});

test("link sem ficha de catálogo: devolve o nome do endereço para a busca", async () => {
  const r = await compararAgora(
    "https://produto.mercadolivre.com.br/MLB-4739054961-capinha-silicone-iphone-15-_JM",
  );
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.match(r.termo ?? "", /capinha silicone iphone 15/i);
});

test("lista oficial recusada (403): o fallback da alternativa responde com o buy-box da ficha", async () => {
  const original = FICHA.buy_box_winner;
  (FICHA as { buy_box_winner: unknown }).buy_box_winner = {
    item_id: "MLB7811771900",
    price: 2400,
    seller_id: 5,
    shipping: { free_shipping: true },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (entrada: RequestInfo | URL) => {
    const u = String(entrada);
    if (/\/products\/MLB\d+\/items/.test(u)) return new Response("{}", { status: 403 });
    if (/\/products\/MLB\d+/.test(u)) return Response.json(FICHA);
    if (/\/users\/\d+/.test(u)) return Response.json({ nickname: "LOJA" });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  try {
    /* Catálogo diferente dos outros testes do arquivo: o cache de ofertas
       (5 min) não pode devolver a lista do teste anterior. */
    const r = await compararAgora(
      "https://www.mercadolivre.com.br/ar-condicionado-lg/p/MLB99999999",
    );
    /* Antes do fallback (09/12), o caminho só-servidor devolvia ok:false
       aqui — a comparação morria na lista oficial recusada. */
    assert.equal(r.ok, true);
    if (!r.ok) return;
    const a = r.analise as { preco: number; modoServidor: boolean; referencias: unknown[] };
    assert.equal(a.preco, 2400);
    assert.equal(a.modoServidor, true);
    assert.equal(a.referencias.length, 0);
  } finally {
    (FICHA as { buy_box_winner: unknown }).buy_box_winner = original;
    globalThis.fetch = originalFetch;
  }
});

test("lista oficial recusada (403) e sem buy-box (variantes, como o Echo Dot 5): a busca pública responde", async () => {
  const original = FICHA.buy_box_winner;
  (FICHA as { buy_box_winner: unknown }).buy_box_winner = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (entrada: RequestInfo | URL) => {
    const u = String(entrada);
    if (/\/products\/MLB\d+\/items/.test(u)) return new Response("{}", { status: 403 });
    if (/\/sites\/MLB\/search/.test(u))
      return Response.json({
        results: [
          {
            id: "MLB7811771900",
            catalog_product_id: "MLB88888888",
            title: "Ar Condicionado LG Inverter 12.000 Btus Frio",
            price: 2250,
            condition: "new",
            thumbnail: "https://http2.mlstatic.com/D_NQ_NP_123-O.jpg",
            seller: { id: 2 },
            shipping: { free_shipping: true },
            official_store_id: null,
            tags: [],
          },
        ],
      });
    if (/\/products\/MLB\d+/.test(u)) return Response.json(FICHA);
    if (/\/users\/\d+/.test(u)) return Response.json({ nickname: "LOJA" });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  try {
    /* RESPOSTA RÁPIDA 2 (09/12): o Echo Dot 5 tem variantes e a ficha não
       traz buy-box. Sem a busca pública, o caminho só-servidor devolvia
       ok:false aqui e a primeira pintura da corrida servidor-primeiro não
       existia — a tela ficava presa na extensão. */
    const r = await compararAgora(
      "https://www.mercadolivre.com.br/ar-condicionado-lg/p/MLB88888888",
    );
    assert.equal(r.ok, true);
    if (!r.ok) return;
    const a = r.analise as { preco: number; modoServidor: boolean; referencias: unknown[] };
    assert.equal(a.preco, 2250);
    assert.equal(a.modoServidor, true);
    assert.equal(a.referencias.length, 0);
  } finally {
    (FICHA as { buy_box_winner: unknown }).buy_box_winner = original;
    globalThis.fetch = originalFetch;
  }
});
