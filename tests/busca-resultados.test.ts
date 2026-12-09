import { describe, expect, test } from "bun:test";

import { marketplaceDe } from "@/lib/afiliado";
import { arteDaBusca, ARTE_NEUTRA, arteDaCategoria } from "@/lib/artes";
import { produtosDaBusca } from "@/lib/busca-sugestoes";
import {
  custoTotalDoCartao,
  faixaDaNota,
  idsDoEndereco,
  mesclarSemRepetir,
  ordenarRecomendados,
  ordenarResultados,
  pontuacaoRecomendada,
} from "@/lib/busca-resultados";

describe("resultados da busca por texto", () => {
  test("o mesmo anúncio do site e do catálogo vira um cartão só", () => {
    const local = [{ url: "https://produto.mercadolivre.com.br/MLB-4012345678-capa-iphone" }];
    const remoto = [
      {
        url: "https://www.mercadolivre.com.br/p/MLB2233445566?pdp_filters=item_id%3AMLB4012345678",
      },
      {
        url: "https://www.mercadolivre.com.br/p/MLB9988776655?pdp_filters=item_id%3AMLB4000000001",
      },
    ];
    const r = mesclarSemRepetir([local, remoto], (i) => i.url);
    expect(r).toHaveLength(2);
    expect(r[0]).toBe(local[0]);
    expect(idsDoEndereco(remoto[0]!.url)).toEqual(["MLB2233445566", "MLB4012345678"]);
  });

  test("nota acima de 4,5 na frente e nota baixa no fim, sem inventar", () => {
    const com = (nota: number) => ({
      item: "MLB1234567",
      avaliacoes: { nota, total: 10 },
      sem: false,
      detalhe: false,
    });
    expect(faixaDaNota(com(4.8) as never)).toBe(0);
    expect(faixaDaNota(undefined)).toBe(1);
    expect(faixaDaNota(com(4.5) as never)).toBe(2);
  });

  test("selo da loja pelo link de afiliado ou endereço", () => {
    expect(marketplaceDe("https://meli.la/1AbCdEf")).toBe("mercadolivre");
    expect(marketplaceDe("https://www.mercadolivre.com.br/p/MLB123456789")).toBe("mercadolivre");
    expect(marketplaceDe("https://amzn.to/3xYz12")).toBe("amazon");
    expect(marketplaceDe("https://s.shopee.com.br/AbC123")).toBe("shopee");
    expect(marketplaceDe("https://exemplo.com/x")).toBeNull();
  });

  test("arte pelo tema da busca, neutra no genérico", () => {
    expect(arteDaBusca("capinha iphone 17 pro max")?.id).toBe("celular-acessorios");
    expect(arteDaBusca("fone bluetooth")?.id).toBe("celular-acessorios");
    expect(arteDaBusca("panela de pressão")?.id).toBe(arteDaCategoria("casa")!.id);
    expect(arteDaBusca("presente para mãe")).toBe(ARTE_NEUTRA);
    /* 28/10: decoração de Natal mostrava panelas. */
    expect(arteDaBusca("decoração de natal")?.src).toBe("/campanhas/estudio-natal.webp");
    expect(arteDaBusca("cortina blackout")).toBe(ARTE_NEUTRA);
  });

  test("arte só quando mostra o produto; senão, fotos dos achados (02/11)", () => {
    /* "lava e seca" mostrava a bancada com air fryer. */
    for (const q of [
      "maquina lava e seca barata",
      "geladeira frost free",
      "ar condicionado barato",
      "fogao 4 bocas",
      "tv 50 polegadas barata",
    ])
      expect(arteDaBusca(q)).toBeNull();
    expect(arteDaBusca("air fryer barata")?.id).toBe("eletrodomesticos");
    expect(arteDaBusca("ps5")?.id).toBe("tecnologia-games");
    expect(arteDaBusca("notebook gamer")?.id).toBe("home-office");
  });

  test("resposta imediata: só o que casa, sem réplica e sem peça", () => {
    const p = (titulo: string) => ({ titulo, imagem: null, preco: 10, url: `https://x/${titulo}` });
    const r = produtosDaBusca("iphone 15", [
      p("Apple iPhone 15 128 GB"),
      p("iPhone 15 réplica 1:1"),
      p("Carcaça iPhone 15 traseira"),
      p("Samsung Galaxy S24"),
    ]);
    expect(r.map((x) => x.titulo)).toEqual(["Apple iPhone 15 128 GB"]);
  });
});

describe("Recomendados por custo total (09/12)", () => {
  const cartao = (
    nome: string,
    preco: number | null,
    resto: {
      frete?: number | null;
      freteGratis?: boolean | null;
      lojaOficial?: boolean;
      maisVendido?: number | null;
      economia?: number | null;
    } = {},
  ) => ({ nome, preco, avaliacao: null, ...resto });

  test("custo total: preço + frete; sem frete conhecido, total estimado", () => {
    expect(custoTotalDoCartao({ preco: 100, freteGratis: true })).toEqual({
      total: 100,
      confirmado: true,
    });
    expect(custoTotalDoCartao({ preco: 100, frete: 35 })).toEqual({
      total: 135,
      confirmado: true,
    });
    expect(custoTotalDoCartao({ preco: 100, freteGratis: false })).toEqual({
      total: 100,
      confirmado: false,
    });
    expect(custoTotalDoCartao({ preco: null, freteGratis: true })).toEqual({
      total: null,
      confirmado: false,
    });
  });

  test("R$ 20 mais barato no produto com R$ 35 de frete fica atrás do frete grátis", () => {
    const lista = [
      cartao("mais barato no produto", 100, { frete: 35, freteGratis: false }),
      cartao("frete grátis", 120, { freteGratis: true }),
    ];
    expect(ordenarRecomendados(lista).map((x) => x.nome)).toEqual([
      "frete grátis",
      "mais barato no produto",
    ]);
  });

  test("frete pago de valor desconhecido também perde para o frete grátis", () => {
    const lista = [
      cartao("frete desconhecido", 100, { freteGratis: false }),
      cartao("frete grátis", 120, { freteGratis: true }),
    ];
    expect(ordenarRecomendados(lista).map((x) => x.nome)).toEqual([
      "frete grátis",
      "frete desconhecido",
    ]);
  });

  test("total desconhecido ordena por último, mesmo sendo o mais barato no produto", () => {
    const lista = [
      cartao("total desconhecido", 50, { freteGratis: false }),
      cartao("total confirmado", 100, { freteGratis: true }),
    ];
    expect(ordenarRecomendados(lista).map((x) => x.nome)).toEqual([
      "total confirmado",
      "total desconhecido",
    ]);
    /* Na pontuação direta, a mesma posição com total estimado é pior. */
    expect(pontuacaoRecomendada(0, { totalEstimado: true })).toBeGreaterThan(
      pontuacaoRecomendada(0, {}),
    );
  });

  test("bônus de nota, mais vendido e loja oficial continuam valendo", () => {
    /* Mesmo total, o com bônus passa na frente. */
    const lista = [
      cartao("sem bônus", 100, { freteGratis: true }),
      cartao("com bônus", 100, { freteGratis: true, lojaOficial: true, maisVendido: 5 }),
    ];
    expect(ordenarRecomendados(lista).map((x) => x.nome)).toEqual(["com bônus", "sem bônus"]);
  });

  test("menor preço continua existindo como opção separada, pelo preço do produto", () => {
    const lista = [
      cartao("mais barato no produto", 100, { frete: 35, freteGratis: false }),
      cartao("frete grátis", 120, { freteGratis: true }),
    ];
    expect(ordenarResultados(lista, "menor-preco").map((x) => x.nome)).toEqual([
      "mais barato no produto",
      "frete grátis",
    ]);
  });
});

