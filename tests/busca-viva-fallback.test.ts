import { describe, expect, test } from "bun:test";

import {
  buscarFallbackVivo,
  cardsDoFallbackVivo,
  type ProdutoDoCatalogo,
} from "../src/lib/busca-guiada";

/* BUSCA VIVA (09/12, categoria zerada): when the stock is empty and both
   search endpoints are refused, the best-seller seeds resolve live by id
   and only a seed whose live catalog read carries a buy-box winner becomes
   a priced card — never an invented price, never a priceless card. */

const ficha = (extra: Partial<ProdutoDoCatalogo> = {}): ProdutoDoCatalogo => ({
  id: "MLB1",
  name: "Desumidificador Elétrico Homtronics 600 mL",
  pictures: [{ url: "http://example.com/foto.jpg" }],
  attributes: [],
  buy_box_winner: { price: 348.62, item_id: "MLB100", currency_id: "BRL", seller_id: 7 },
  ...extra,
});

describe("cardsDoFallbackVivo (pure mapping)", () => {
  test("winner gives a priced card with the winning listing in the link", () => {
    const r = cardsDoFallbackVivo(
      [{ produto: "MLB1", nome: "Desumidificador Elétrico Homtronics 600 mL" }],
      [ficha()],
    );
    expect(r).toHaveLength(1);
    expect(r[0]!.produto).toBe("MLB1");
    expect(r[0]!.item).toBe("MLB100");
    expect(r[0]!.preco).toBe(348.62);
    expect(r[0]!.url).toBe("https://www.mercadolivre.com.br/p/MLB1?pdp_filters=item_id%3AMLB100");
  });

  test("no winner, no price, fake name or type mismatch: no card, never invented", () => {
    expect(
      cardsDoFallbackVivo([{ produto: "MLB1", nome: "Desumidificador" }], [ficha({ buy_box_winner: null })]),
    ).toEqual([]);
    expect(
      cardsDoFallbackVivo(
        [{ produto: "MLB1", nome: "Desumidificador" }],
        [ficha({ buy_box_winner: { price: 0, item_id: "MLB100" } })],
      ),
    ).toEqual([]);
    expect(
      cardsDoFallbackVivo(
        [{ produto: "MLB1", nome: "Desumidificador Réplica 1:1" }],
        [ficha({ name: "Desumidificador Réplica 1:1" })],
      ),
    ).toEqual([]);
    expect(
      cardsDoFallbackVivo(
        [{ produto: "MLB1", nome: "Desumidificador" }],
        [ficha({ name: "Umidificador de Ar" })],
        { tipo: "desumidificador" },
      ),
    ).toEqual([]);
  });

  test("range and floor shields apply; one card per product", () => {
    const sementes = [
      { produto: "MLB1", nome: "Desumidificador A" },
      { produto: "MLB2", nome: "Desumidificador B" },
      { produto: "MLB1", nome: "Desumidificador A" },
    ];
    const fichas = [
      ficha({ id: "MLB1" }),
      ficha({ id: "MLB2", buy_box_winner: { price: 9999, item_id: "MLB200" } }),
      ficha({ id: "MLB1" }),
    ];
    expect(cardsDoFallbackVivo(sementes, fichas, { precoMax: 500 })).toHaveLength(1);
    expect(cardsDoFallbackVivo(sementes, fichas, { precoMax: 500 })[0]!.produto).toBe("MLB1");
    expect(cardsDoFallbackVivo(sementes, fichas, { pisoPreco: 500 })).toHaveLength(1);
    expect(cardsDoFallbackVivo(sementes, fichas, { pisoPreco: 500 })[0]!.produto).toBe("MLB2");
  });
});

describe("buscarFallbackVivo (seeds + live reads)", () => {
  /* Chainable stub for lerDoEmAlta's em_alta_catalogo read; the ilike
     pattern is ignored here, tituloCombina does the real filtering. */
  const dbFalso = (linhas: Array<{ produto: string; nome: string; posicao: number | null }>) => {
    const cadeia: Record<string, unknown> = {};
    cadeia["select"] = () => cadeia;
    cadeia["ilike"] = () => cadeia;
    cadeia["order"] = () => cadeia;
    cadeia["limit"] = () => cadeia;
    cadeia["then"] = (ok: (v: unknown) => unknown) => Promise.resolve({ data: linhas }).then(ok);
    return { from: () => cadeia };
  };
  const fichas: Record<string, ProdutoDoCatalogo | null> = {
    MLB1: ficha({ id: "MLB1" }),
    MLB2: ficha({
      id: "MLB2",
      name: "Desumidificador De Ar Komeco Antimofo",
      buy_box_winner: { price: 313.4, item_id: "MLB200", currency_id: "BRL", seller_id: 8 },
    }),
    MLB3: ficha({ id: "MLB3", name: "Caixa de Som Bluetooth", buy_box_winner: null }),
  };
  const lerFicha = async (id: string) => fichas[id] ?? null;

  test("plural node name seeds live cards with price", async () => {
    const r = await buscarFallbackVivo(
      dbFalso([
        { produto: "MLB1", nome: "Desumidificador Elétrico Homtronics 600 mL", posicao: 1 },
        { produto: "MLB2", nome: "Desumidificador De Ar Komeco Antimofo", posicao: 2 },
        { produto: "MLB3", nome: "Caixa de Som Bluetooth", posicao: 3 },
      ]),
      ["desumidificadores"],
      { tipo: "desumidificador" },
      lerFicha,
    );
    expect(r.map((x) => x.produto)).toEqual(["MLB1", "MLB2"]);
    expect(r.every((x) => typeof x.preco === "number" && x.preco > 0)).toBe(true);
  });

  test("no database handle or no seeds: empty, never a throw", async () => {
    expect(await buscarFallbackVivo(null, ["desumidificadores"], {}, lerFicha)).toEqual([]);
    expect(await buscarFallbackVivo(dbFalso([]), ["desumidificadores"], {}, lerFicha)).toEqual([]);
  });
});
