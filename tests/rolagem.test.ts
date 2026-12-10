import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { desligarRestauracaoDoNavegador, irParaTopo } from "../src/lib/rolagem";

describe("irParaTopo", () => {
  const chamadas: Array<{ tipo: string; alvo?: string }> = [];
  let elemento: { scrollIntoView: () => void } | null = null;

  beforeEach(() => {
    chamadas.length = 0;
    elemento = null;
    (globalThis as Record<string, unknown>).window = {
      scrollTo: (x: number, y: number) => chamadas.push({ tipo: "topo", alvo: `${x},${y}` }),
    };
    (globalThis as Record<string, unknown>).document = {
      getElementById: (id: string) => {
        chamadas.push({ tipo: "buscar", alvo: id });
        return elemento;
      },
    };
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
    delete (globalThis as Record<string, unknown>).document;
    delete (globalThis as Record<string, unknown>).history;
  });

  test("sem âncora vai ao topo e não procura elemento", () => {
    irParaTopo();
    expect(chamadas).toEqual([{ tipo: "topo", alvo: "0,0" }]);
  });

  test("com âncora existente rola até ela e não vai ao topo", () => {
    elemento = { scrollIntoView: () => chamadas.push({ tipo: "ancora" }) };
    irParaTopo("dicas");
    expect(chamadas).toEqual([
      { tipo: "buscar", alvo: "dicas" },
      { tipo: "ancora" },
    ]);
  });

  test("com âncora inexistente cai no topo", () => {
    irParaTopo("sumiu");
    expect(chamadas).toEqual([
      { tipo: "buscar", alvo: "sumiu" },
      { tipo: "topo", alvo: "0,0" },
    ]);
  });

  test("âncora vazia vai ao topo", () => {
    irParaTopo("");
    expect(chamadas).toEqual([{ tipo: "topo", alvo: "0,0" }]);
  });
});

describe("desligarRestauracaoDoNavegador", () => {
  test("põe o navegador em manual", () => {
    const historyStub = { scrollRestoration: "auto" };
    (globalThis as Record<string, unknown>).history = historyStub;
    desligarRestauracaoDoNavegador();
    expect(historyStub.scrollRestoration).toBe("manual");
  });

  test("sem history (SSR) não quebra", () => {
    expect(() => desligarRestauracaoDoNavegador()).not.toThrow();
  });
});
