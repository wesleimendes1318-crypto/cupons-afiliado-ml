import { describe, expect, test } from "bun:test";

import {
  motivoDoRanking,
  ordenarPorPontuacao,
  pontuarItemVitrine,
} from "@/lib/vitrines-ranking";

describe("pontuarItemVitrine", () => {
  test("pesos máximos somam 1", () => {
    expect(
      pontuarItemVitrine({
        nota: 5,
        totalAvaliacoes: 50,
        economiaReais: 20,
        preco: 100,
        freteGratis: true,
        origemEmAlta: "vendidos",
        lojaOficial: true,
      }),
    ).toBeCloseTo(1);
  });

  test("nota abaixo de 4,5 e campos ausentes não pontuam (só a origem base)", () => {
    expect(pontuarItemVitrine({ nota: 4.4, totalAvaliacoes: 900 })).toBeCloseTo(0.07);
    expect(pontuarItemVitrine({})).toBeCloseTo(0.07);
  });

  test("procura: vendidos > tendência > curadoria", () => {
    const v = pontuarItemVitrine({ origemEmAlta: "vendidos" });
    const t = pontuarItemVitrine({ origemEmAlta: "tendencia" });
    const c = pontuarItemVitrine({ origemEmAlta: "curadoria" });
    expect(v).toBeGreaterThan(t);
    expect(t).toBeGreaterThan(c);
  });

  test("economia é relativa: R$ 20 em R$ 5.000 não pontua, em R$ 50 sim", () => {
    expect(pontuarItemVitrine({ economiaReais: 20, preco: 5000 })).toBeCloseTo(0.07);
    expect(pontuarItemVitrine({ economiaReais: 20, preco: 50 })).toBeCloseTo(0.37);
  });

  test("economia precisa de 5% do preço e de ao menos R$ 10", () => {
    expect(pontuarItemVitrine({ economiaReais: 9, preco: 50 })).toBeCloseTo(0.07);
    expect(pontuarItemVitrine({ economiaReais: 250, preco: 5000 })).toBeCloseTo(0.37);
    expect(pontuarItemVitrine({ economiaReais: 249, preco: 5000 })).toBeCloseTo(0.07);
  });

  test("sem preço conhecido, vale a régua antiga de R$ 20", () => {
    expect(pontuarItemVitrine({ economiaReais: 19.99 })).toBeCloseTo(0.07);
    expect(pontuarItemVitrine({ economiaReais: 20 })).toBeCloseTo(0.37);
  });

  test("ordenar é estável no empate", () => {
    const l = [
      { id: "a", nota: 4.6 },
      { id: "b", nota: 4.9, total: 60 },
      { id: "c", nota: 4.6 },
    ];
    expect(
      ordenarPorPontuacao(l, (x) => ({ nota: x.nota, totalAvaliacoes: x.total })).map((x) => x.id),
    ).toEqual(["b", "a", "c"]);
  });
});

describe("economia acima de procura (09/12)", () => {
  test("economia real vence produto muito vendido e caro", () => {
    const comEconomia = {
      nota: 4.8,
      totalAvaliacoes: 60,
      economiaReais: 100,
      preco: 500,
      freteGratis: true,
      origemEmAlta: "curadoria",
    };
    const vendidoECaro = {
      nota: 4.8,
      totalAvaliacoes: 60,
      economiaReais: null,
      preco: 900,
      freteGratis: true,
      origemEmAlta: "vendidos",
    };
    expect(pontuarItemVitrine(comEconomia)).toBeGreaterThan(pontuarItemVitrine(vendidoECaro));
    expect(
      ordenarPorPontuacao(
        [
          { id: "vendido e caro", ...vendidoECaro },
          { id: "economia real", ...comEconomia },
        ],
        (x) => ({
          nota: x.nota,
          totalAvaliacoes: x.totalAvaliacoes,
          economiaReais: x.economiaReais,
          preco: x.preco,
          freteGratis: x.freteGratis,
          origemEmAlta: x.origemEmAlta,
        }),
      ).map((x) => x.id),
    ).toEqual(["economia real", "vendido e caro"]);
  });

  test("no empate, vence a maior economia no total", () => {
    const l = [
      { id: "vendido", nota: 5, origemEmAlta: "tendencia", economiaReais: 0, preco: 500 },
      {
        id: "economia",
        nota: undefined as number | undefined,
        origemEmAlta: "curadoria",
        economiaReais: 100,
        preco: 500,
      },
    ];
    expect(
      ordenarPorPontuacao(l, (x) => ({
        nota: x.nota,
        origemEmAlta: x.origemEmAlta,
        economiaReais: x.economiaReais,
        preco: x.preco,
      })).map((x) => x.id),
    ).toEqual(["economia", "vendido"]);
  });
});

describe("motivoDoRanking", () => {
  test("economia real no total é o motivo", () => {
    expect(motivoDoRanking({ economiaReais: 100, preco: 500, total: 400 }, 400)).toBe(
      "Maior economia no total",
    );
  });

  test("menor total confirmado é o motivo sem economia real", () => {
    expect(motivoDoRanking({ preco: 400, total: 400 }, 400)).toBe("Menor total");
    expect(motivoDoRanking({ preco: 500, total: 500 }, 400)).toBeNull();
  });

  test("sem total conhecido, não há selo de menor total", () => {
    expect(motivoDoRanking({ preco: 400 }, 400)).toBeNull();
  });
});

