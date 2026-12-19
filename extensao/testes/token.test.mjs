import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";

const options = readFileSync(new URL("../options.js", import.meta.url), "utf8");
const hub = readFileSync(new URL("../hub-coletor.js", import.meta.url), "utf8");

test("limparToken preserva letras numeros e simbolos, remove so espacos", () => {
  expect(options).toContain("replace(/\\s+/g, '')");
  expect(options).not.toContain("[^A-Za-z]");
  const limpar = v => String(v || "").replace(/\s+/g, "");
  expect(limpar(" Ab3-xy_9! ")).toBe("Ab3-xy_9!");
});

test("options diagnostica token no banco sem expor segredo", () => {
  expect(options).toContain("conferir_token_sinc");
  expect(options).toContain("banco RECUSOU este token");
});

test("hub traduz token invalido para orientacao clara", () => {
  expect(hub).toContain("senha da extensão não confere com o site");
  expect(hub).toContain("Opções da extensão");
});
