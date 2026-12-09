import { describe, expect, test } from "bun:test";

import { chaveConexaoValida, tokenMlValido, urlConexaoMl } from "../src/lib/ml-conexao";

describe("ml-conexao: chave de conexão", () => {
  test("só string com 16+ caracteres vale", () => {
    expect(chaveConexaoValida("")).toBe(false);
    expect(chaveConexaoValida("curta")).toBe(false);
    expect(chaveConexaoValida("123456789012345")).toBe(false);
    expect(chaveConexaoValida("1234567890123456")).toBe(true);
    expect(chaveConexaoValida(crypto.randomUUID())).toBe(true);
    expect(chaveConexaoValida(null)).toBe(false);
    expect(chaveConexaoValida(123)).toBe(false);
  });

  test("URL aponta para /api/public/ml-conectar com a chave", () => {
    expect(urlConexaoMl("abc1234567890123")).toBe(
      "https://melhorescolha.io/api/public/ml-conectar?chave=abc1234567890123",
    );
  });

  test("token de usuário válido só com access token e prazo futuro", () => {
    expect(tokenMlValido({})).toBe(false);
    expect(tokenMlValido({ ml_access_token: "tok" })).toBe(false);
    expect(tokenMlValido({ ml_access_token: "tok", ml_token_ate: String(Date.now() - 1000) })).toBe(false);
    expect(tokenMlValido({ ml_access_token: "tok", ml_token_ate: String(Date.now() + 3600_000) })).toBe(true);
  });
});
