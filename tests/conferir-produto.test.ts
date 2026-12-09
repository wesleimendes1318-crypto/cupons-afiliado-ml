import assert from "node:assert/strict";
import test from "node:test";

import {
  CONFIANCA_MINIMA,
  CONFIANCA_QUARENTENA,
  segundoSinal,
  vereditoFinal,
} from "../src/lib/conferir-produto";

test("confianca minima e 90 e a quarentena e 80-89 (N1)", () => {
  assert.equal(CONFIANCA_MINIMA, 90);
  assert.equal(CONFIANCA_QUARENTENA, 80);
});

test("confianca 85 vira parecido e nunca e recomendado (N1)", () => {
  const f = vereditoFinal(
    { titulo: "Fone JBL Tune 520BT Preto" },
    { titulo: "Fone JBL Tune 520BT Preto" },
    { igual: true, confianca: 85, motivo: "igual" },
  );
  assert.equal(f.igual, false);
  assert.equal(f.parecido, true);
  assert.match(f.motivo, /quarentena/);
});

test("confianca 89 ainda e quarentena; 90 com tudo batendo vira mesmo produto (N1)", () => {
  const q = vereditoFinal(
    { titulo: "Fone JBL Tune 520BT Preto" },
    { titulo: "Fone JBL Tune 520BT Preto" },
    { igual: true, confianca: 89, motivo: "igual" },
  );
  assert.equal(q.igual, false);
  assert.equal(q.parecido, true);
  const ok = vereditoFinal(
    { titulo: "Fone JBL Tune 520BT Preto" },
    { titulo: "Fone JBL Tune 520BT Preto" },
    { igual: true, confianca: 90, motivo: "igual" },
  );
  assert.equal(ok.igual, true);
  assert.equal(ok.parecido, false);
});

test("mesma foto com outro modelo nao e mesmo produto (N1)", () => {
  const f = vereditoFinal(
    { titulo: "iPhone 15 Pro Max 256GB" },
    { titulo: "iPhone 16 Pro Max 256GB" },
    { igual: true, confianca: 95, mesmaFoto: true, motivo: "mesma foto" },
  );
  assert.equal(f.igual, false);
  assert.equal(f.parecido, true);
  assert.match(f.motivo, /Modelo/);
});

test("mesma foto com outra voltagem nao e mesmo produto (N1)", () => {
  const f = vereditoFinal(
    { titulo: "Geladeira Frost Free 220V", fatos: "220V" },
    { titulo: "Geladeira Frost Free 127V", fatos: "127V" },
    { igual: true, confianca: 95, mesmaFoto: true, motivo: "mesma foto" },
  );
  assert.equal(f.igual, false);
  assert.equal(f.parecido, true);
  assert.match(f.motivo, /Voltagem/);
});

test("bivolt contra 220V continua valendo (N1)", () => {
  const s = segundoSinal(
    { titulo: "Geladeira Frost Free Bivolt" },
    { titulo: "Geladeira Frost Free 220V" },
  );
  assert.equal(s.ok, true);
  const f = vereditoFinal(
    { titulo: "Geladeira Frost Free Bivolt" },
    { titulo: "Geladeira Frost Free 220V" },
    { igual: true, confianca: 95, motivo: "igual" },
  );
  assert.equal(f.igual, true);
});

test("outra marca com a mesma foto nem parecido e (N1)", () => {
  const s = segundoSinal(
    { titulo: "iPhone 15 Pro Max 256GB" },
    { titulo: "Galaxy S24 Ultra 256GB" },
  );
  assert.equal(s.ok, false);
  assert.equal(s.descartar, true);
  const f = vereditoFinal(
    { titulo: "iPhone 15 Pro Max 256GB" },
    { titulo: "Galaxy S24 Ultra 256GB" },
    { igual: true, confianca: 95, mesmaFoto: true, motivo: "mesma foto" },
  );
  assert.equal(f.igual, false);
  assert.equal(f.parecido, false);
});

test("confianca abaixo de 80 nao e igual (N1)", () => {
  const f = vereditoFinal(
    { titulo: "Fone JBL Tune 520BT Preto" },
    { titulo: "Fone JBL Tune 520BT Preto" },
    { igual: true, confianca: 79, motivo: "igual" },
  );
  assert.equal(f.igual, false);
});
