import assert from "node:assert/strict";
import test from "node:test";

import {
  LIMIAR_EMBEDDING_DIFERENTE,
  LIMIAR_EMBEDDING_IGUAL,
  MODELO_EMBEDDING_PADRAO,
  classificarSimilaridade,
  compararFotosPorEmbedding,
  embutirComCache,
  limparCacheEmbeddings,
  provedorEmbeddingsAtivo,
  provedorEmbeddingsPadrao,
  similaridadeCosseno,
  type ProvedorEmbeddings,
} from "../src/lib/visao-embeddings";

/* Provedor falso: devolve vetores fixos por imagem e conta as chamadas,
   para provar que o cache evita a segunda chamada para o mesmo par. */
function provedorFalso(vetores: Record<string, readonly number[]>): ProvedorEmbeddings & { chamadas: number } {
  const p = {
    nome: "falso",
    modelo: "teste",
    chamadas: 0,
    async embutir(imagens: string[]) {
      p.chamadas += 1;
      return imagens.map((img) => vetores[img] ?? null);
    },
  };
  return p;
}

test("provedor local desligado por padrao: sem variavel, nada muda", () => {
  delete process.env["VISAO_EMBEDDINGS_URL"];
  delete process.env["OLLAMA_EMBEDDINGS_URL"];
  assert.equal(provedorEmbeddingsAtivo(), false);
  assert.equal(provedorEmbeddingsPadrao(), null);
});

test("provedor local liga so com a variavel de ambiente", () => {
  process.env["VISAO_EMBEDDINGS_URL"] = "http://100.90.59.30:11434";
  try {
    assert.equal(provedorEmbeddingsAtivo(), true);
    const p = provedorEmbeddingsPadrao();
    assert.ok(p);
    assert.equal(p?.modelo, MODELO_EMBEDDING_PADRAO);
  } finally {
    delete process.env["VISAO_EMBEDDINGS_URL"];
  }
});

test("similaridade de cosseno: identico 1, ortogonal 0, oposto -1", () => {
  assert.equal(similaridadeCosseno([1, 0], [1, 0]), 1);
  assert.equal(similaridadeCosseno([1, 0], [0, 1]), 0);
  assert.equal(similaridadeCosseno([1, 0], [-1, 0]), -1);
  assert.equal(similaridadeCosseno([], []), 0);
  assert.equal(similaridadeCosseno([1, 2], [1]), 0);
});

test("limiares sao conservadores e a faixa do meio e duvida", () => {
  /* Valores iniciais: a faixa de "igual" e estreita de proposito, para
     que so foto quase identica decida sozinha e o resto caia no VLM. */
  assert.ok(LIMIAR_EMBEDDING_IGUAL >= 0.9, "igual so com similaridade muito alta");
  assert.ok(LIMIAR_EMBEDDING_DIFERENTE <= 0.6, "diferente so com similaridade muito baixa");
  assert.ok(LIMIAR_EMBEDDING_DIFERENTE < LIMIAR_EMBEDDING_IGUAL);
  assert.equal(classificarSimilaridade(0.95), "igual");
  assert.equal(classificarSimilaridade(0.7), "duvida");
  assert.equal(classificarSimilaridade(0.3), "diferente");
  assert.equal(classificarSimilaridade(LIMIAR_EMBEDDING_IGUAL), "igual");
  assert.equal(classificarSimilaridade(LIMIAR_EMBEDDING_DIFERENTE), "diferente");
});

test("CALIBRACAO PENDENTE (Fase 4): os limiares sao iniciais, nao medidos", () => {
  /* Este teste documenta o que falta: os limiares acima NAO foram
     calibrados nos pares de fotos do site. A calibracao real depende do
     benchmark da Fase 4 (CLIP instalado no Ollama, pares iguais e
     diferentes com veredito registrado). Se esse benchmark mudar os
     limiares, este teste muda junto ÔÇö ele nao prova que os valores estao
     certos, so que eles existem, sao conservadores e sao calibr├íveis. */
  assert.equal(typeof LIMIAR_EMBEDDING_IGUAL, "number");
  assert.equal(typeof LIMIAR_EMBEDDING_DIFERENTE, "number");
});

test("cache evita segunda chamada para o mesmo par de fotos", async () => {
  limparCacheEmbeddings();
  const provedor = provedorFalso({
    fotoA: [1, 0],
    fotoB: [1, 0],
    fotoC: [0, 1],
  });
  const r1 = await compararFotosPorEmbedding(
    provedor,
    { base64: "fotoA", chaveCache: "url-foto-a" },
    { base64: "fotoB", chaveCache: "url-foto-b" },
  );
  assert.equal(r1?.decisao, "igual");
  /* Uma chamada por foto distinta (referencia + candidato). */
  assert.equal(provedor.chamadas, 2);
  /* Mesmo par de novo: tudo vem do cache, nenhuma chamada a mais. */
  const r2 = await compararFotosPorEmbedding(
    provedor,
    { base64: "fotoA", chaveCache: "url-foto-a" },
    { base64: "fotoB", chaveCache: "url-foto-b" },
  );
  assert.equal(r2?.decisao, "igual");
  assert.equal(provedor.chamadas, 2);
  /* Foto nova: so ela e embutida; a referencia reutiliza o cache. */
  const r3 = await compararFotosPorEmbedding(
    provedor,
    { base64: "fotoA", chaveCache: "url-foto-a" },
    { base64: "fotoC", chaveCache: "url-foto-c" },
  );
  assert.equal(r3?.decisao, "diferente");
  assert.equal(provedor.chamadas, 3);
  limparCacheEmbeddings();
});

test("embutirComCache guarda por chave e nao recalcula", async () => {
  limparCacheEmbeddings();
  const provedor = provedorFalso({ fotoA: [1, 2, 3] });
  const v1 = await embutirComCache(provedor, "fotoA", "url-a");
  const v2 = await embutirComCache(provedor, "fotoA", "url-a");
  assert.deepEqual(v1, [1, 2, 3]);
  assert.deepEqual(v2, [1, 2, 3]);
  assert.equal(provedor.chamadas, 1);
  limparCacheEmbeddings();
});

test("provedor que falha devolve null e quem chamou cai para o VLM", async () => {
  limparCacheEmbeddings();
  const provedor = provedorFalso({});
  const r = await compararFotosPorEmbedding(
    provedor,
    { base64: "fotoA", chaveCache: "url-a" },
    { base64: "fotoB", chaveCache: "url-b" },
  );
  assert.equal(r, null);
  limparCacheEmbeddings();
});
