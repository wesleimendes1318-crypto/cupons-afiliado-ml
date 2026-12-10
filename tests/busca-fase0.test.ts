import { beforeEach, describe, expect, test } from "bun:test";

import { foraDoModelo } from "@/lib/busca-intencao";
import { limparUltimoErroMl, ultimoErroMl } from "@/lib/ml-api";
import { formasDoTipo, nomeTemOTipo, tipoDoProduto } from "@/lib/termo-busca";

describe("fase 0 (09/12): tipo composto", () => {
  test('"air fryer" vira "airfryer" e não "air"', () => {
    expect(tipoDoProduto("air fryer")).toBe("airfryer");
    expect(tipoDoProduto("Air Fryer Mondial 4L")).toBe("airfryer");
    expect(tipoDoProduto("ar condicionado split 12000")).toBe("arcondicionado");
    expect(tipoDoProduto("tv 50 polegadas")).toBe("tv");
  });

  test("o nome traz o tipo composto, e MacBook Air não é air fryer", () => {
    expect(nomeTemOTipo("Air Fryer Mondial 4L", "airfryer")).toBe(true);
    expect(nomeTemOTipo("MacBook Air de 13 polegadas", "airfryer")).toBe(false);
    expect(nomeTemOTipo("Ar Condicionado Split 12000 BTUs", "arcondicionado")).toBe(true);
    expect(nomeTemOTipo("Armário de cozinha", "arcondicionado")).toBe(false);
  });

  test("formas do tipo para o estoque", () => {
    expect(formasDoTipo("airfryer")).toEqual(["airfryer", "air fryer"]);
    expect(formasDoTipo("arcondicionado")).toEqual(["arcondicionado", "ar condicionado"]);
    expect(formasDoTipo("tv")).toEqual(["tv"]);
  });
});

describe("fase 0 (09/12): alias PS e assertividade de versão preservada", () => {
  test('"PS5" no título é "PlayStation 5": o base não é descartado pelo alias', () => {
    expect(foraDoModelo("Console PS5 1TB", "Sony", "PlayStation 5")).toBe(false);
    expect(foraDoModelo("Console PlayStation 5 1TB", "Sony", "PlayStation 5")).toBe(false);
  });

  test("outra versão continua fora (ordem do Weslei de 28/10)", () => {
    expect(foraDoModelo("Apple iPhone 15 Pro 128 GB", "Apple", "iPhone 15")).toBe(true);
    expect(foraDoModelo("Apple iPhone 15 128 GB Preto", "Apple", "iPhone 15")).toBe(false);
    expect(foraDoModelo("Console PlayStation 5 Slim", "Sony", "PlayStation 5")).toBe(true);
  });

  test("outra marca e outro modelo continuam fora", () => {
    expect(foraDoModelo("Console Xbox Series X", "Sony", "PlayStation 5")).toBe(true);
    expect(foraDoModelo("Tênis Nike TC 7900", "Nike", "TC 7900")).toBe(false);
    expect(foraDoModelo("Tênis Vans Old Skool", "Nike", "TC 7900")).toBe(true);
  });
});

describe("fase 0 (09/12): observabilidade do Mercado Livre", () => {
  /* The last error is module state: other test files record API failures
     through the same module, so this file resets it instead of depending
     on running first. */
  beforeEach(() => limparUltimoErroMl());
  test("sem erro registrado no início", () => {
    expect(ultimoErroMl()).toBeNull();
  });
});
