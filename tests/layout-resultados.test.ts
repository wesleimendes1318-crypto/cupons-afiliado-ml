/* FASE 2 — LAYOUT DAS PÁGINAS DE RESULTADOS (09/12/2026).
   Cobre o que o layout mostra: o veredito único da tela (decisaoDaTela),
   a linha da segunda opção, o prazo, a idade da comparação e o corte dos
   parecidos que não valem a pena (vão para "ver todos"). O selo do motivo
   do ranking (motivoDoRanking) e o selo sem-dados (vereditoDoPreco) já têm
   teste próprio (vitrines-ranking.test.ts e veredito-preco.test.ts). */

import { describe, expect, test } from "bun:test";

import {
  decisaoDaTela,
  totalDaOpcao,
  type Opcao,
} from "@/lib/ajudar-escolher";
import {
  diasAtePrazo,
  economiaDoHeroi,
  idadeTexto,
  linhaSegundaOpcao,
  parecidoValeAPena,
} from "@/components/BuscaPorLink";
import { melhorOpcaoDaBusca, type CartaoDaBusca } from "@/components/BuscaGuiada";

/* toLocaleString("pt-BR") põe espaço inquebrável depois de "R$". */
const semNbsp = (t: string | null | undefined) => t?.replace(/\u00A0/g, " ") ?? null;

function opcao(parcial: Partial<Opcao> & { n: number }): Opcao {
  return {
    tipo: "mesmo",
    titulo: "Smartphone Samsung Galaxy A55 5G 256GB Azul",
    loja: "Loja A",
    preco: 2000,
    freteGratis: true,
    custoFrete: null,
    prazoAte: null,
    internacional: false,
    tributosEstimados: null,
    lojaOficial: false,
    link: "https://meli.la/teste-a55-a",
    muda: null,
    vantagem: null,
    semelhanca: 100,
    mesmaFoto: false,
    detalhes: null,
    avaliacoes: { nota: 4.8, total: 120 },
    imagem: null,
    precos: null,
    ...parcial,
  };
}

describe("decisaoDaTela (herói da melhor opção)", () => {
  test("vence o menor total, com motivo e segunda opção", () => {
    const colado = opcao({
      n: 0,
      tipo: "colado",
      loja: "Anúncio colado",
      preco: 1999,
      freteGratis: false,
      custoFrete: 30,
      link: "https://meli.la/teste-a55-colado",
    });
    const lojaB = opcao({
      n: 1,
      loja: "Loja B",
      preco: 1980,
      freteGratis: true,
      link: "https://meli.la/teste-a55-b",
    });
    const d = decisaoDaTela([colado, lojaB]);
    expect(d.melhorMesmo?.loja).toBe("Loja B");
    expect(totalDaOpcao(d.melhorMesmo!)).toBe(1980);
    expect(d.segundaOpcao?.loja).toBe("Anúncio colado");
    expect(d.motivo).toMatch(/mais barato no total/i);
    expect(semNbsp(d.motivoSegunda)).toMatch(/Perdeu por R\$ 49,00 no total/);
    expect(d.segundaChegaDiasAntes).toBeNull();
  });

  test("empate no total: vence quem chega antes, e a segunda chega dias depois", () => {
    const a = opcao({
      n: 0,
      tipo: "colado",
      preco: 2000,
      freteGratis: true,
      prazoAte: "2026-12-15",
      link: "https://meli.la/teste-a55-colado",
    });
    const b = opcao({
      n: 1,
      loja: "Loja B",
      preco: 2000,
      freteGratis: true,
      prazoAte: "2026-12-12",
      link: "https://meli.la/teste-a55-b",
    });
    const d = decisaoDaTela([a, b], null, null, "2026-12-09");
    expect(d.melhorMesmo?.loja).toBe("Loja B");
    /* A segunda chega depois, não antes: segundaChegaDiasAntes é null. */
    expect(d.segundaChegaDiasAntes).toBeNull();
    expect(d.motivo).toMatch(/chega 3 dias antes/i);
    expect(d.motivoSegunda).toMatch(/chega 3 dias depois/i);
  });

  test("vencedora mais barata mas mais lenta: a segunda chega dias antes", () => {
    const colado = opcao({
      n: 0,
      tipo: "colado",
      preco: 2000,
      freteGratis: true,
      prazoAte: "2026-12-12",
      link: "https://meli.la/teste-a55-colado",
    });
    const lojaB = opcao({
      n: 1,
      loja: "Loja B",
      preco: 1900,
      freteGratis: true,
      prazoAte: "2026-12-20",
      link: "https://meli.la/teste-a55-b",
    });
    const d = decisaoDaTela([colado, lojaB], null, null, "2026-12-09");
    expect(d.melhorMesmo?.loja).toBe("Loja B");
    expect(d.segundaChegaDiasAntes).toBe(8);
    expect(semNbsp(d.motivo)).toMatch(/R\$ 100,00 mais barato no total/i);
  });

  test("frete pago sem valor não disputa a melhor opção", () => {
    const colado = opcao({
      n: 0,
      tipo: "colado",
      loja: "Anúncio colado",
      preco: 2000,
      freteGratis: true,
      link: "https://meli.la/teste-a55-colado",
    });
    const semFrete = opcao({
      n: 1,
      loja: "Loja C",
      preco: 1900,
      freteGratis: false,
      custoFrete: null,
      link: "https://meli.la/teste-a55-c",
    });
    const d = decisaoDaTela([colado, semFrete]);
    expect(totalDaOpcao(semFrete)).toBeNull();
    expect(d.melhorMesmo?.loja).toBe("Anúncio colado");
  });
});

describe("linhaSegundaOpcao", () => {
  test("total, diferença e dias depois na mesma frase", () => {
    const v = opcao({
      n: 1,
      loja: "Loja B",
      preco: 1980,
      freteGratis: true,
      prazoAte: "2026-12-12",
    });
    const s = opcao({
      n: 0,
      tipo: "colado",
      preco: 1999,
      freteGratis: false,
      custoFrete: 30,
      prazoAte: "2026-12-16",
    });
    expect(semNbsp(linhaSegundaOpcao(v, s, null, "Perdeu por R$ 49,00 no total."))).toBe(
      "A segunda opção custa R$ 2.029,00 no total, R$ 49,00 a mais, chega 4 dias depois.",
    );
  });

  test("segunda mais rápida: a linha diz que ela chega antes", () => {
    const v = opcao({
      n: 1,
      loja: "Loja B",
      preco: 1900,
      freteGratis: true,
      prazoAte: "2026-12-20",
    });
    const s = opcao({
      n: 0,
      tipo: "colado",
      preco: 2000,
      freteGratis: true,
      prazoAte: "2026-12-12",
    });
    expect(semNbsp(linhaSegundaOpcao(v, s, 8, "Perdeu por R$ 100,00 no total."))).toBe(
      "A segunda opção custa R$ 2.000,00 no total, R$ 100,00 a mais, chega 8 dias antes.",
    );
  });

  test("sem total dos dois lados, usa o motivo da derrota", () => {
    const v = opcao({ n: 1, preco: 2000, freteGratis: false, custoFrete: null });
    const s = opcao({ n: 0, tipo: "colado", preco: 2000, freteGratis: true });
    expect(totalDaOpcao(v)).toBeNull();
    expect(linhaSegundaOpcao(v, s, null, "Empatou no total com a melhor opção.")).toBe(
      "Empatou no total com a melhor opção.",
    );
  });

  test("sem segunda opção, não há linha", () => {
    const v = opcao({ n: 0, tipo: "colado", preco: 2000, freteGratis: true });
    expect(linhaSegundaOpcao(v, null, null, null)).toBeNull();
  });
});

describe("diasAtePrazo", () => {
  test("hoje, amanhã e data inválida", () => {
    expect(diasAtePrazo("2026-12-09", "2026-12-09")).toBe(0);
    expect(diasAtePrazo("2026-12-12", "2026-12-09")).toBe(3);
    expect(diasAtePrazo(null, "2026-12-09")).toBeNull();
    expect(diasAtePrazo("invalida", "2026-12-09")).toBeNull();
  });
});

describe("idadeTexto", () => {
  test("agora, minutos, horas e dias", () => {
    const agora = new Date("2026-12-09T12:00:00Z").getTime();
    expect(idadeTexto("2026-12-09T12:00:00Z", agora)).toBe("agora");
    expect(idadeTexto("2026-12-09T11:35:00Z", agora)).toBe("há 25 min");
    expect(idadeTexto("2026-12-09T10:00:00Z", agora)).toBe("há 2 h");
    expect(idadeTexto("2026-12-07T12:00:00Z", agora)).toBe("há 2 dias");
    expect(idadeTexto(null, agora)).toBe("agora");
  });
});

describe("parecidoValeAPena (decisão 11A)", () => {
  const titulo = "Smartphone Samsung Galaxy A55 5G 256GB Azul";
  function parecido(parcial: Record<string, unknown>) {
    return {
      titulo: "Smartphone Samsung Galaxy A54 5G 128GB Azul",
      imagem: null,
      preco: 1700,
      diferenca: null,
      muda: "128GB em vez de 256GB",
      mesmaFoto: false,
      semelhanca: 90,
      lojaOficial: false,
      daBuscaOficial: false,
      sugerido: false,
      vantagem: null,
      qualidade: "equivalente",
      qualidadeMotivo: null,
      desvantagens: null,
      vendedor: "Loja P",
      mercadoLider: null,
      avaliacoes: { nota: 4.8, total: 90 },
      link: "https://meli.la/teste-a54-p",
      url: null,
      semAfiliado: false,
      freteGratis: true,
      custoFrete: null,
      detalhes: null,
      precos: null,
      item: "MLB1",
      ...parcial,
    } as unknown as Parameters<typeof parecidoValeAPena>[0];
  }

  test("muito parecido e mais barato no total: vale a pena", () => {
    expect(parecidoValeAPena(parecido({}), 1999, titulo, null)).toBe(true);
  });

  test("muito parecido mas mais caro no total: vai para ver todos", () => {
    expect(parecidoValeAPena(parecido({ preco: 2100 }), 1999, titulo, null)).toBe(false);
  });

  test("pouco parecido (semelhança 50): vai para ver todos", () => {
    expect(parecidoValeAPena(parecido({ semelhanca: 50 }), 1999, titulo, null)).toBe(false);
  });

  test("qualidade inferior: vai para ver todos mesmo sendo mais barato", () => {
    expect(
      parecidoValeAPena(parecido({ qualidade: "inferior" }), 1999, titulo, null),
    ).toBe(false);
  });

  test("frete pago sem valor (total sem confirmação): vai para ver todos", () => {
    expect(
      parecidoValeAPena(
        parecido({ freteGratis: false, custoFrete: null }),
        1999,
        titulo,
        null,
      ),
    ).toBe(false);
  });

  test("sugerido na página do anúncio e mais barato que o colado: vale a pena", () => {
    expect(
      parecidoValeAPena(
        parecido({ semelhanca: 50, sugerido: true, preco: 1500 }),
        1999,
        titulo,
        null,
        1800,
      ),
    ).toBe(true);
  });
});

describe("faixa Melhor opção desta busca (Fase 2, resto)", () => {
  const cartao = (parcial: Partial<CartaoDaBusca> & { nome: string }): CartaoDaBusca => ({
    chave: parcial.nome,
    item: "",
    avaliacao: null,
    nome: parcial.nome,
    imagem: null,
    preco: null,
    url: `https://exemplo/${encodeURIComponent(parcial.nome)}`,
    link: null,
    outroLink: null,
    freteGratis: null,
    lojaOficial: false,
    quando: null,
    economia: null,
    maisVendido: null,
    voltagem: null,
    ...parcial,
  });

  test("menor preço com frete grátis vence; frete pago não conta como total", () => {
    const melhor = melhorOpcaoDaBusca([
      cartao({ nome: "A barato sem frete grátis", preco: 100, freteGratis: false }),
      cartao({ nome: "B frete grátis", preco: 120, freteGratis: true }),
      cartao({ nome: "C frete grátis mais caro", preco: 150, freteGratis: true }),
    ]);
    expect(melhor?.nome).toBe("B frete grátis");
  });

  test("sem frete grátis confirmado, não há faixa", () => {
    expect(
      melhorOpcaoDaBusca([
        cartao({ nome: "A", preco: 100, freteGratis: false }),
        cartao({ nome: "B", preco: 90, freteGratis: null }),
      ]),
    ).toBeNull();
    expect(melhorOpcaoDaBusca([cartao({ nome: "C", preco: null, freteGratis: true })])).toBeNull();
    expect(melhorOpcaoDaBusca([])).toBeNull();
  });
});

describe("economiaDoHeroi (09/12, tela de resultados: economia em primeiro, ancoragem)", () => {
  test("Echo Dot 5: R$ 459,00 contra R$ 479,90 — economia de R$ 20,90", () => {
    const vencedora = opcao({ n: 0, preco: 459, freteGratis: true });
    const segunda = opcao({ n: 1, preco: 479.9, freteGratis: true });
    expect(economiaDoHeroi(vencedora, segunda)).toEqual({
      economia: 20.9,
      totalSegunda: 479.9,
    });
  });

  test("diferença abaixo de R$ 0,50: sem economia a afirmar, mas o total de referência aparece", () => {
    const vencedora = opcao({ n: 0, preco: 459, freteGratis: true });
    const segunda = opcao({ n: 1, preco: 459.2, freteGratis: true });
    expect(economiaDoHeroi(vencedora, segunda)).toEqual({
      economia: null,
      totalSegunda: 459.2,
    });
  });

  test("sem segunda opção, não há economia nem referência", () => {
    expect(economiaDoHeroi(opcao({ n: 0, preco: 459, freteGratis: true }), null)).toBeNull();
  });

  test("segunda sem total (frete pago sem valor): não há economia nem referência", () => {
    const vencedora = opcao({ n: 0, preco: 459, freteGratis: true });
    const segunda = opcao({ n: 1, preco: 400, freteGratis: false, custoFrete: null });
    expect(economiaDoHeroi(vencedora, segunda)).toBeNull();
  });
});
