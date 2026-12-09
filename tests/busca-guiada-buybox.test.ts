import { describe, expect, test } from "bun:test";

import { ofertaDoBuyBox, type ProdutoDoCatalogo } from "../src/lib/busca-guiada";

/* ALTERNATIVA (09/12): the catalog read answers 200 while /items stays 403,
   and the product carries its buy-box winner. The card takes the winner's
   price and listing — never an invented number. */

const produto = (extra: Partial<ProdutoDoCatalogo> = {}): ProdutoDoCatalogo => ({
  id: "MLB1",
  name: "Echo Dot 5ª Geração",
  pictures: [{ url: "http://example.com/foto.jpg" }],
  attributes: [],
  buy_box_winner: { price: 299.9, item_id: "MLB100", currency_id: "BRL", seller_id: 7 },
  ...extra,
});

describe("buy-box fallback (09/12)", () => {
  test("winner gives a priced card with the winning listing in the link", () => {
    const r = ofertaDoBuyBox(produto());
    expect(r?.produto).toBe("MLB1");
    expect(r?.item).toBe("MLB100");
    expect(r?.preco).toBe(299.9);
    expect(r?.url).toBe("https://www.mercadolivre.com.br/p/MLB1?pdp_filters=item_id%3AMLB100");
    expect(r?.freteGratis).toBeNull();
    expect(r?.lojaOficial).toBe(false);
    expect(r?.imagem).toBe("https://example.com/foto.jpg");
  });

  test("winner shipping answer is kept when the catalog carries it", () => {
    const r = ofertaDoBuyBox(
      produto({ buy_box_winner: { price: 90, item_id: "MLB100", shipping: { free_shipping: true } } }),
    );
    expect(r?.freteGratis).toBe(true);
  });

  test("no winner (variants), no price or bad listing: no card, never invented", () => {
    expect(ofertaDoBuyBox(produto({ buy_box_winner: null }))).toBeNull();
    expect(ofertaDoBuyBox(produto({ buy_box_winner: { price: 90, item_id: "MLB100" }, id: undefined }))).toBeNull();
    expect(ofertaDoBuyBox(produto({ buy_box_winner: { item_id: "MLB100" } }))).toBeNull();
    expect(ofertaDoBuyBox(produto({ buy_box_winner: { price: 0, item_id: "MLB100" } }))).toBeNull();
    expect(ofertaDoBuyBox(produto({ buy_box_winner: { price: 90, item_id: "OUTRO1" } }))).toBeNull();
  });
});
