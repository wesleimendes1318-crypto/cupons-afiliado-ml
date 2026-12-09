import assert from "node:assert/strict";
import { test } from "node:test";

import {
  medianaDosPrecos,
  precoAbsurdo,
  precoAbsurdoNaCategoria,
  precoImpossivel,
  precoMuitoAbaixo,
  precoMuitoAbaixoDaMedianaDaCategoria,
  precoMuitoAbaixoDoHistorico,
  precosDoMesmoProduto,
  semOfertasImpossiveis,
  tetoPreco,
} from "../src/lib/preco-suspeito";
import type { PontoPreco } from "../src/lib/veredito-preco";

test("casos reais de 09/10 ficam fora do canal", () => {
  /* Malbec: colado R$ 379, lojas R$ 200 e R$ 361,34. */
  const malbec = precosDoMesmoProduto({
    preco: 379,
    outrasLojas: [
      { preco: 200, final: 200 },
      { preco: 361.34, final: 361.34 },
    ],
  });
  assert.deepEqual(malbec, [379, 200, 361.34]);
  assert.equal(precoMuitoAbaixo(200, malbec), true);
  /* Aspirador: colado R$ 227,38, lojas R$ 50 e R$ 120. */
  const aspirador = precosDoMesmoProduto({
    preco: "227.38",
    outrasLojas: [{ final: "50" }, { final: "120" }],
  });
  assert.equal(precoMuitoAbaixo(50, aspirador), true);
});

test("desconto normal continua valendo", () => {
  assert.equal(precoMuitoAbaixo(279.9, [299.9, 279.9, 289]), false);
  /* Com menos de 3 preços não há mediana: não julga. */
  assert.equal(medianaDosPrecos([100, 20]), null);
  assert.equal(precoMuitoAbaixo(20, [100, 20]), false);
  assert.equal(precosDoMesmoProduto(null).length, 0);
});

test("teto por categoria: TV legitima de R$ 55.000 aparece, leitura errada some", () => {
  assert.equal(tetoPreco("tvs"), 60_000);
  assert.equal(tetoPreco("celulares"), 15_000);
  assert.equal(tetoPreco("eletrodomesticos"), 60_000);
  assert.equal(tetoPreco("categoria-que-nao-existe"), 60_000);
  assert.equal(precoAbsurdoNaCategoria("tvs", 55_000), false);
  assert.equal(precoAbsurdoNaCategoria("eletronicos", 55_000), false);
  assert.equal(precoAbsurdoNaCategoria("tvs", 98_919), true);
  assert.equal(precoAbsurdoNaCategoria("celulares", 16_000), true);
  assert.equal(precoAbsurdoNaCategoria("celulares", 12_000), false);
  /* Sem categoria, vale o maior teto: os erros x1000 somem, a sauna fica. */
  assert.equal(precoAbsurdo(4_664_550), true);
  assert.equal(precoAbsurdo(98_919), true);
  assert.equal(precoAbsurdo(26_833.71), false);
});

test("celular de R$ 800 com preco impossivel continua escondido", () => {
  /* Outra loja a menos da metade do preco do proprio produto. */
  assert.equal(precoImpossivel(800, 2000), true);
  assert.equal(precoImpossivel(1100, 2000), false);
  const analise = semOfertasImpossiveis({
    preco: 2000,
    outrasLojas: [{ final: 800 }, { final: 1900 }],
  });
  assert.deepEqual(
    analise.outrasLojas?.map((o) => o.final),
    [1900],
  );
});

test("desconto vs mediana da categoria: 50% abaixo e suspeito", () => {
  assert.equal(precoMuitoAbaixoDaMedianaDaCategoria(400, 1000), true);
  assert.equal(precoMuitoAbaixoDaMedianaDaCategoria(500, 1000), false);
  assert.equal(precoMuitoAbaixoDaMedianaDaCategoria(600, 1000), false);
  assert.equal(precoMuitoAbaixoDaMedianaDaCategoria(400, null), false);
});

test("variacao vs historico: 40% abaixo do menor dos ultimos 30 dias e suspeito", () => {
  const agora = new Date("2026-12-09T12:00:00-03:00").getTime();
  const dias = (n: number) => new Date(agora - n * 86400000).toISOString();
  const pontos: PontoPreco[] = [
    { p: 1000, em: dias(20) },
    { p: 1100, em: dias(10) },
    { p: 1050, em: dias(1) },
  ];
  assert.equal(precoMuitoAbaixoDoHistorico(550, pontos, agora), true);
  assert.equal(precoMuitoAbaixoDoHistorico(600, pontos, agora), false);
  assert.equal(precoMuitoAbaixoDoHistorico(700, pontos, agora), false);
  /* Leitura de mais de 30 dias nao conta: o menor recente e 1000. */
  const velho: PontoPreco[] = [
    { p: 500, em: dias(40) },
    { p: 1000, em: dias(5) },
    { p: 1000, em: dias(2) },
  ];
  assert.equal(precoMuitoAbaixoDoHistorico(550, velho, agora), true);
  /* Com menos de 2 leituras recentes nao ha o que julgar. */
  assert.equal(precoMuitoAbaixoDoHistorico(100, [{ p: 1000, em: dias(2) }], agora), false);
});
