import { describe, expect, test } from "bun:test";

import {
  compararPorCustoTotal,
  custoFreteDaOferta,
  escolherOpcoes,
} from "@/lib/mesmo-produto";
import type { CandidatoEscolha, ContextoEscolha } from "@/lib/mesmo-produto";

/* B3 (09/12/2026): a escolha é pelo custo total (preço menos cupom + frete).
   Loja A R$ 100 + frete R$ 30 custa R$ 130 no total; loja B R$ 115 com frete
   grátis custa R$ 115: B vence, mesmo com o preço do produto maior. */

const loja = (over: Partial<CandidatoEscolha> & { item: string }): CandidatoEscolha => ({
  url: `https://www.mercadolivre.com.br/p/MLB1?pdp_filters=item_id%3A${over.item}`,
  preco: 100,
  sellerId: 1,
  economiaCupom: 0,
  achadoNaBusca: false,
  catalogo: "MLB1",
  freteGratis: true,
  custoFrete: null,
  lojaOficial: null,
  mesmaLoja: false,
  ehItemAtual: false,
  ...over,
});

const ctx = (over: Partial<ContextoEscolha> = {}): ContextoEscolha => ({
  precoAtual: 140,
  finalAtual: 140,
  totalAtual: 140,
  economiaAqui: 0,
  freteAqui: true,
  ...over,
});

describe("custoFreteDaOferta", () => {
  test("lê o shipping.cost da lista oficial", () => {
    expect(custoFreteDaOferta({ shipping: { cost: 30, free_shipping: false } })).toBe(30);
    expect(custoFreteDaOferta({ shipping: { cost: 44.92, free_shipping: false } })).toBe(44.92);
  });

  test("frete grátis ou desconhecido não tem valor", () => {
    expect(custoFreteDaOferta({ shipping: { cost: 0, free_shipping: false } })).toBeNull();
    expect(custoFreteDaOferta({ shipping: { free_shipping: true, cost: 0 } })).toBeNull();
    expect(custoFreteDaOferta({})).toBeNull();
    expect(custoFreteDaOferta({ shipping: { cost: "30" } })).toBeNull();
  });
});

describe("escolherOpcoes pelo custo total", () => {
  test("loja A R$ 100 + frete R$ 30 perde para a loja B R$ 115 frete grátis", () => {
    const opcoes = escolherOpcoes(
      [
        loja({ item: "MLB-A", sellerId: 1, preco: 100, freteGratis: false, custoFrete: 30 }),
        loja({ item: "MLB-B", sellerId: 2, preco: 115, freteGratis: true }),
      ],
      /* Colado com frete pago: a loja A pode entrar na comparação (a proteção
         só exclui frete pago quando o colado tem frete grátis). */
      ctx({ freteAqui: false }),
    );
    expect(opcoes.map((o) => o.item)).toEqual(["MLB-B", "MLB-A"]);
    expect(opcoes[0]?.total).toBe(115);
    expect(opcoes[0]?.ganho).toBe(25);
    expect(opcoes[0]?.motivo).toBe("mais_barata");
    expect(opcoes[1]?.total).toBe(130);
    expect(opcoes[1]?.ganho).toBe(10);
  });

  test("frete desconhecido: frete pago sem valor nunca passa na frente de frete grátis", () => {
    const opcoes = escolherOpcoes(
      [
        loja({ item: "MLB-E", sellerId: 1, preco: 100, freteGratis: false, custoFrete: null }),
        loja({ item: "MLB-B", sellerId: 2, preco: 115, freteGratis: true }),
      ],
      /* Colado com frete pago: a loja E pode entrar; com o total desconhecido,
         ela ordena depois da loja B, de total conhecido. */
      ctx({ freteAqui: false }),
    );
    expect(opcoes.map((o) => o.item)).toEqual(["MLB-B", "MLB-E"]);
    expect(opcoes[1]?.total).toBeNull();
  });

  test("frete pago que ainda vence no total vence (cliente também com frete pago)", () => {
    const opcoes = escolherOpcoes(
      [
        loja({ item: "MLB-C", sellerId: 1, preco: 90, freteGratis: false, custoFrete: 10 }),
        loja({ item: "MLB-D", sellerId: 2, preco: 115, freteGratis: true }),
      ],
      ctx({ freteAqui: false }),
    );
    expect(opcoes.map((o) => o.item)).toEqual(["MLB-C", "MLB-D"]);
    expect(opcoes[0]?.total).toBe(100);
    expect(opcoes[0]?.ganho).toBe(40);
  });

  test("frete pago nunca vira recomendação quando o colado tem frete grátis", () => {
    const opcoes = escolherOpcoes(
      [
        loja({ item: "MLB-C", sellerId: 1, preco: 90, freteGratis: false, custoFrete: 10 }),
        loja({ item: "MLB-D", sellerId: 2, preco: 115, freteGratis: true }),
      ],
      ctx({ freteAqui: true }),
    );
    expect(opcoes.map((o) => o.item)).toEqual(["MLB-D"]);
  });

  test("mais barata no preço mas mais cara no total não vira opção", () => {
    const opcoes = escolherOpcoes(
      [loja({ item: "MLB-F", sellerId: 1, preco: 138, freteGratis: false, custoFrete: 10 })],
      ctx(),
    );
    expect(opcoes).toEqual([]);
  });

  test("tem_cupom vale no total: cupom que não cobre o frete não vira opção", () => {
    const comCupom = escolherOpcoes(
      [loja({ item: "MLB-G", sellerId: 1, preco: 141, economiaCupom: 2, freteGratis: true })],
      ctx(),
    );
    expect(comCupom[0]?.motivo).toBe("tem_cupom");
    expect(comCupom[0]?.total).toBe(139);
    const comFrete = escolherOpcoes(
      [
        loja({
          item: "MLB-H",
          sellerId: 1,
          preco: 141,
          economiaCupom: 2,
          freteGratis: false,
          custoFrete: 10,
        }),
      ],
      ctx(),
    );
    expect(comFrete).toEqual([]);
  });

  test("mesma loja: fica o anúncio de menor custo total", () => {
    const opcoes = escolherOpcoes(
      [
        loja({ item: "MLB-X", sellerId: 1, preco: 100, freteGratis: false, custoFrete: 30 }),
        loja({ item: "MLB-Y", sellerId: 1, preco: 120, freteGratis: true }),
      ],
      ctx(),
    );
    expect(opcoes.map((o) => o.item)).toEqual(["MLB-Y"]);
    expect(opcoes[0]?.total).toBe(120);
  });

  test("mesma loja do colado só entra com outro anúncio ao menos R$ 0,50 mais barato", () => {
    /* R$ 139,60 é só R$ 0,40 mais barato que o colado: fora, mesmo com cupom
       que daria ganho no total. */
    const quase = escolherOpcoes(
      [loja({ item: "MLB-M", sellerId: 1, preco: 139.6, economiaCupom: 5, mesmaLoja: true })],
      ctx(),
    );
    expect(quase).toEqual([]);
    /* R$ 137 é R$ 3 mais barato no total: entra. */
    const maisBarato = escolherOpcoes(
      [loja({ item: "MLB-M", sellerId: 1, preco: 137, mesmaLoja: true })],
      ctx(),
    );
    expect(maisBarato.map((o) => o.item)).toEqual(["MLB-M"]);
    expect(maisBarato[0]?.ganho).toBe(3);
  });

  test("o próprio anúncio colado nunca vira opção", () => {
    const opcoes = escolherOpcoes(
      [loja({ item: "MLB-EU", sellerId: 1, preco: 100, ehItemAtual: true })],
      ctx(),
    );
    expect(opcoes).toEqual([]);
  });
});

describe("compararPorCustoTotal", () => {
  test("custo desconhecido vai depois de todo custo conhecido", () => {
    const lista = [
      { total: null, final: 100, economia: 0 },
      { total: 115, final: 115, economia: 0 },
      { total: 100, final: 90, economia: 0 },
    ];
    expect([...lista].sort(compararPorCustoTotal).map((o) => o.total)).toEqual([100, 115, null]);
  });
});
