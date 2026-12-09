import assert from "node:assert/strict";
import test from "node:test";

import { conferirMesmoProduto } from "../src/lib/conferir-produto";
import { recomendarSemIa } from "../src/lib/ia-reserva";
import {
  ORCAMENTO_ROTAS,
  limparOrcamentoEmMemoria,
  marcarRotaEsgotada,
  registrarUso,
  temCota,
  usosDaRotaHoje,
} from "../src/lib/orcamento-llm";
import { chamarIa } from "../src/lib/public-ai-api";
import { gerarComModelos } from "../src/lib/conferir-produto";

/* Sem banco e sem chave no ambiente de teste: `temCota`/`registrarUso`
   valem so pela memoria, e as leituras de `ia_cotas` caem no catch. */

test("cada rota tem um teto diario e a conferencia por foto tem o maior", () => {
  for (const [rota, cfg] of Object.entries(ORCAMENTO_ROTAS)) {
    assert.ok(cfg.tetoDia > 0, rota);
    assert.ok(cfg.descricao.length > 0, rota);
  }
  assert.ok(ORCAMENTO_ROTAS["conferir-foto"].tetoDia >= ORCAMENTO_ROTAS["recomendar"].tetoDia);
});

test("registrarUso ate o teto esgota a rota; limpar devolve a cota", async () => {
  limparOrcamentoEmMemoria();
  assert.equal(await temCota("classificar"), true);
  for (let i = 0; i < ORCAMENTO_ROTAS["classificar"].tetoDia; i++) await registrarUso("classificar");
  assert.equal(usosDaRotaHoje("classificar"), ORCAMENTO_ROTAS["classificar"].tetoDia);
  assert.equal(await temCota("classificar"), false);
  /* Outra rota nao e afetada pelo esgotamento desta. */
  assert.equal(await temCota("recomendar"), true);
  limparOrcamentoEmMemoria();
  assert.equal(await temCota("classificar"), true);
});

test("sem cota, chamarIa falha rapido (429) sem chamar a rede", async () => {
  limparOrcamentoEmMemoria();
  await marcarRotaEsgotada("recomendar");
  assert.equal(await temCota("recomendar"), false);
  const r = await chamarIa("teste", { rota: "recomendar" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.status, 429);
  limparOrcamentoEmMemoria();
});

test("sem cota, a rota de recomendacao devolve a resposta calculada", async () => {
  limparOrcamentoEmMemoria();
  await marcarRotaEsgotada("recomendar");
  const resultado = await chamarIa("quero cupom netshoes", { rota: "recomendar" });
  assert.equal(resultado.ok, false);
  /* E o que a rota faz quando `chamarIa` falha: `recomendarSemIa`. */
  const calculada = recomendarSemIa("quero cupom netshoes", [
    { id: 1, vendedor: "Netshoes", categoria: "Esporte", desconto: "10%", teto: 50, compra_min: 100 },
  ]);
  assert.equal(calculada.fonte, "calculo");
  assert.equal(calculada.escolhas[0]?.id, 1);
  limparOrcamentoEmMemoria();
});

test("sem cota, gerarComModelos devolve 429 sem precisar de chave", async () => {
  limparOrcamentoEmMemoria();
  await marcarRotaEsgotada("conferir-foto");
  const r = await gerarComModelos([{ text: "teste" }], { rota: "conferir-foto", prazo: 1000 });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.status, 429);
  limparOrcamentoEmMemoria();
});

test("sem cota, conferirMesmoProduto devolve veredito por regra (nao conferido por foto)", async () => {
  limparOrcamentoEmMemoria();
  await marcarRotaEsgotada("conferir-foto");
  const r = await conferirMesmoProduto(
    { titulo: "Fone JBL Tune 520BT Preto" },
    [{ titulo: "Fone JBL Tune 520BT Preto" }],
  );
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.modelo, "regra");
  assert.deepEqual(r.iguais, []);
  assert.equal(r.avaliacao.length, 1);
  assert.equal(r.avaliacao[0]?.igual, false);
  assert.match(r.avaliacao[0]?.motivo ?? "", /n├úo conferido por foto/);
  /* Segundo sinal sem contradicao: fica como parecido, nunca como igual. */
  assert.equal(r.avaliacao[0]?.parecido, true);
  limparOrcamentoEmMemoria();
});

test("com cota, conferirMesmoProduto sem chave nao inventa veredito por regra", async () => {
  /* Sem GEMINI_API_KEY o VLM falha (503) e o comportamento antigo se
     mantem: a falha volta para quem chamou, em vez de um veredito
     inventado. So a falta de COTA (429) vira resposta calculada. */
  limparOrcamentoEmMemoria();
  const r = await conferirMesmoProduto(
    { titulo: "Fone JBL Tune 520BT Preto" },
    [{ titulo: "Fone JBL Tune 520BT Preto" }],
  );
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.status, 503);
  limparOrcamentoEmMemoria();
});
