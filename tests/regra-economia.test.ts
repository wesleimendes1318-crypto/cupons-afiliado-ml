import { describe, expect, test } from "bun:test";

import { descontoReal, descontoRealNoTotal, economiaNoTotal } from "@/lib/regra-economia";

/* N2 (09/12/2026): a régua de economia é sobre o custo total (produto +
   frete). Uma economia no preço do produto que o frete anula não é economia
   real. */

describe("descontoReal no custo total", () => {
  test("economia de R$ 30 anulada por frete de R$ 35 não é economia real", () => {
    const base = { final: 200, freteGratis: true };
    const oferta = { final: 170, freteGratis: false, custoFrete: 35 };
    expect(economiaNoTotal(base, oferta)).toBe(-5);
    expect(descontoRealNoTotal(base, oferta)).toBe(false);
    expect(descontoReal(-5, 200)).toBe(false);
  });

  test("economia real no total: colado com frete pago, oferta com frete grátis", () => {
    const base = { final: 200, freteGratis: false, custoFrete: 35 };
    const oferta = { final: 170, freteGratis: true };
    expect(economiaNoTotal(base, oferta)).toBe(65);
    expect(descontoRealNoTotal(base, oferta)).toBe(true);
  });

  test("R$ 30 ou mais no total continua passando", () => {
    expect(descontoReal(30, 200)).toBe(true);
    expect(descontoReal(29, 200)).toBe(false);
  });

  test("exceção para produto barato vale no total: R$ 12 em R$ 50 (24%)", () => {
    expect(descontoReal(12, 50)).toBe(true);
    expect(
      descontoRealNoTotal({ final: 50, freteGratis: true }, { final: 38, freteGratis: true }),
    ).toBe(true);
  });

  test("exceção para produto barato não passa abaixo de R$ 10 nem de 20%", () => {
    expect(descontoReal(9, 40)).toBe(false);
    expect(descontoReal(12, 100)).toBe(false);
    expect(
      descontoRealNoTotal({ final: 50, freteGratis: true }, { final: 41, freteGratis: true }),
    ).toBe(false);
  });

  test("frete pago sem valor: total desconhecido, sem economia afirmada", () => {
    const base = { final: 200, freteGratis: true };
    const oferta = { final: 170, freteGratis: false, custoFrete: null };
    expect(economiaNoTotal(base, oferta)).toBeNull();
    expect(descontoRealNoTotal(base, oferta)).toBe(false);
  });

  test("frete igual dos dois lados não muda a economia", () => {
    const base = { final: 200, freteGratis: false, custoFrete: 20 };
    const oferta = { final: 170, freteGratis: false, custoFrete: 20 };
    expect(economiaNoTotal(base, oferta)).toBe(30);
    expect(descontoRealNoTotal(base, oferta)).toBe(true);
  });
});
