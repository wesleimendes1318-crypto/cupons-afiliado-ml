import { describe, expect, test } from "bun:test";

import { achadoDoGarimpo, linhasDoAcervo, resultadoDoAcervo, tituloCombina } from "../src/lib/acervo";

const base = { produto: "MLB123", item: "MLB456", nome: "Tênis Feminino", imagem: null, preco: 90, url: "https://www.mercadolivre.com.br/p/MLB123", freteGratis: true };

describe("acervo", () => {
  test("keeps only listings with ids, price and a shipping answer", () => {
    const linhas = linhasDoAcervo("Tênis Feminino", [
      base,
      { ...base, produto: "x" },
      { ...base, produto: "MLB9", preco: null },
      { ...base, produto: "MLB8", freteGratis: null },
    ] as never);
    expect(linhas.map((l) => l.produto)).toEqual(["MLB123"]);
    expect(linhas[0]!.termos).toEqual(["tenis feminino"]);
    expect(resultadoDoAcervo(linhas[0]!).preco).toBe(90);
  });

  test("title must hold every meaningful word of the term", () => {
    expect(tituloCombina("tênis feminino", "Tenis Casual Feminino Branco")).toBe(true);
    expect(tituloCombina("tênis feminino", "Sandália Feminina")).toBe(false);
  });

  test("plural ending in -es matches the singular title (09/12, busca viva)", () => {
    expect(tituloCombina("desumidificadores", "Desumidificador Elétrico Homtronics 600 mL")).toBe(true);
    expect(tituloCombina("umidificadores", "Umidificador de Ar Komeco Antimofo")).toBe(true);
    expect(tituloCombina("ventiladores", "Ventilador de Mesa Mondial 40 cm")).toBe(true);
    expect(tituloCombina("liquidificadores", "Liquidificador Philips 2 Litros")).toBe(true);
    expect(tituloCombina("aspiradores", "Aspirador de Pó Electrolux")).toBe(true);
    expect(tituloCombina("desumidificadores", "Umidificador de Ar")).toBe(false);
  });

  test("garimpo find uses the price of the listing the link opens", () => {
    const url = "https://www.mercadolivre.com.br/p/MLB123?pdp_filters=item_id%3AMLB456";
    const r = achadoDoGarimpo({ titulo: "Tênis", imagem: null, preco: "99.9", url_produto: url, frete_gratis: true });
    expect(r?.preco).toBe(99.9);
    expect(r?.url).toBe(url);
    expect(achadoDoGarimpo({ titulo: "Tênis", imagem: null, preco: 99, url_produto: url, frete_gratis: false })).toBeNull();
    expect(achadoDoGarimpo({ titulo: "Tênis", imagem: null, preco: 99, url_produto: "https://x/p/MLB1", frete_gratis: true })).toBeNull();
  });
});

import { ordenarPorProcura } from "../src/lib/acervo";

test("most wanted first, ties keep order", () => {
  const r = (produto: string, extra = {}) => ({ ...base, produto, item: produto.replace("MLB", "MLB9"), ...extra });
  const lista = [r("MLB1"), r("MLB2"), r("MLB3", { lojaOficial: true }), r("MLB4")] as never[];
  const s = { vendidos: new Map([["MLB4", 10]]), tendencia: new Set(["MLB2"]), vezes: new Map<string, number>() };
  expect(ordenarPorProcura(lista, s).map((x: { produto: string }) => x.produto)).toEqual(["MLB4", "MLB2", "MLB3", "MLB1"]);
});

describe("acervo related reads", () => {
  test("wildcard pattern matches accented titles", async () => {
    const { curinga } = await import("../src/lib/acervo");
    const re = new RegExp(`^${curinga("luminaria").replace(/_/g, ".")}$`);
    expect(re.test("luminária")).toBe(true);
    expect(re.test("luminaria")).toBe(true);
  });
});

describe("best-seller index seeds (09/12, alternative feed)", () => {
  test("ids match the term; stale rows are seeds too, never prices", async () => {
    const { lerDoEmAlta } = await import("../src/lib/acervo");
    const linhas = [
      { produto: "MLB1", nome: "Echo Dot 5ª Geração", posicao: 1, atualizado_em: "2026-11-23T00:00:00Z" },
      { produto: "MLB2", nome: "Echo Dot 5 com Alexa", posicao: 2, atualizado_em: "2026-11-23T00:00:00Z" },
      { produto: "MLB3", nome: "Caixa de Som Bluetooth", posicao: 3, atualizado_em: "2026-11-23T00:00:00Z" },
      { produto: "MLB1", nome: "Echo Dot 5ª Geração", posicao: 1, atualizado_em: "2026-11-23T00:00:00Z" },
    ];
    const db = {
      from: () => ({
        select: () => ({
          ilike: () => ({
            order: () => ({ limit: () => Promise.resolve({ data: linhas, error: null }) }),
          }),
        }),
      }),
    };
    const r = await lerDoEmAlta(db as never, "echo dot 5");
    expect(r.map((x) => x.produto)).toEqual(["MLB1", "MLB2"]);
    expect(r[0]).toEqual({ produto: "MLB1", nome: "Echo Dot 5ª Geração", posicao: 1 });
  });
});

describe("origin of an offer (09/12, continuous audit)", () => {
  test("rows carry their source; the alternative leg stamps catalogo", async () => {
    const { linhasDoAcervo, guardarNoAcervo } = await import("../src/lib/acervo");
    expect(linhasDoAcervo("Echo Dot 5", [base] as never)[0]!.origem).toBe("api");
    expect(linhasDoAcervo("Echo Dot 5", [base] as never, "catalogo")[0]!.origem).toBe("catalogo");
    const enviadas: unknown[] = [];
    const db = { rpc: async (_nome: string, args: unknown) => { enviadas.push(args); return 0; } };
    await guardarNoAcervo(db as never, "Echo Dot 5", [base] as never, "catalogo");
    expect(((enviadas[0] as { p_linhas: { origem: string }[] }).p_linhas[0]!).origem).toBe("catalogo");
  });
});
