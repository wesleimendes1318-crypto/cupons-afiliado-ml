import assert from "node:assert/strict";
import test from "node:test";

import { conferirMesmoProduto, gerarComModelos } from "../src/lib/conferir-produto";
import {
  MAX_FOTOS_RESERVA_GROQ,
  MODELO_RESERVA_GROQ,
  NOME_RESERVA_GROQ,
  URL_RESERVA_GROQ,
  limparReservaGroqEmMemoria,
  partesParaChat,
  reservaGroqAtiva,
} from "../src/lib/fila-nuvem";
import { limparOrcamentoEmMemoria, marcarRotaEsgotada } from "../src/lib/orcamento-llm";

/* Fila de nuvem gratuita (Fase 5): Gemini -> Gemma -> reserva Groq, com
   queda para a resposta calculada quando nao ha cota. A rede e toda
   simulada aqui: nenhum teste gasta cota de producao nem precisa de
   chave real. As chaves abaixo sao valores obviamente falsos, so para
   ligar os caminhos de codigo. */

const CHAVE_FALSA = "chave-de-teste-obviamente-falsa";

type FetchFalso = {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  headers: { get: () => string | null };
};

function resposta(status: number, corpo: unknown): FetchFalso {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => corpo,
    headers: { get: () => null },
  };
}

function googleOk(texto: string): FetchFalso {
  return resposta(200, { candidates: [{ content: { parts: [{ text: texto }] } }] });
}

function googleFalha(): FetchFalso {
  return resposta(500, { error: { message: "erro interno" } });
}

function groqOk(texto: string): FetchFalso {
  return resposta(200, { choices: [{ message: { content: texto } }] });
}

const chamadas: string[] = [];
let fetchOriginal: typeof fetch | undefined;

function instalarFetch(
  responder: (url: string) => FetchFalso,
): void {
  fetchOriginal ??= globalThis.fetch;
  chamadas.length = 0;
  (globalThis as { fetch: unknown }).fetch = (async (url: unknown) => {
    const u = String(url);
    chamadas.push(u);
    return responder(u) as unknown as Response;
  }) as unknown as typeof fetch;
}

function restaurarFetch(): void {
  if (fetchOriginal) globalThis.fetch = fetchOriginal;
}

function configurarChaves(comGroq: boolean): void {
  process.env["GEMINI_API_KEY"] = CHAVE_FALSA;
  if (comGroq) process.env["GROQ_API_KEY"] = CHAVE_FALSA;
  else delete process.env["GROQ_API_KEY"];
}

function limparChaves(): void {
  delete process.env["GEMINI_API_KEY"];
  delete process.env["GROQ_API_KEY"];
}

function preparar(): void {
  limparOrcamentoEmMemoria();
  limparReservaGroqEmMemoria();
}

test("a reserva Groq e o modelo qwen3.8-27b, com no maximo 3 fotos por pedido", () => {
  assert.equal(MODELO_RESERVA_GROQ, "qwen/qwen3.8-27b");
  assert.equal(MAX_FOTOS_RESERVA_GROQ, 3);
  assert.match(NOME_RESERVA_GROQ, /^groq:/);
});

test("partesParaChat converte texto e foto para o formato da Groq", () => {
  const partes = partesParaChat([
    { text: "Responda so JSON" },
    { inline_data: { mime_type: "image/jpeg", data: "AAAA" } },
  ]);
  assert.equal(partes[0]?.type, "text");
  assert.equal(partes[0]?.text, "Responda so JSON");
  assert.equal(partes[1]?.type, "image_url");
  assert.equal(partes[1]?.image_url?.url, "data:image/jpeg;base64,AAAA");
});

test("sem chave da reserva, ela fica desligada", () => {
  delete process.env["GROQ_API_KEY"];
  assert.equal(reservaGroqAtiva(), false);
  process.env["GROQ_API_KEY"] = CHAVE_FALSA;
  assert.equal(reservaGroqAtiva(), true);
  delete process.env["GROQ_API_KEY"];
});

test("Google falha em tudo e a reserva Groq responde: ordem Gemini -> Gemma -> Groq", async () => {
  preparar();
  configurarChaves(true);
  instalarFetch((url) => {
    if (url.startsWith(URL_RESERVA_GROQ)) return groqOk('{"ok":true}');
    if (url.includes("generativelanguage.googleapis.com")) return googleFalha();
    return resposta(500, {});
  });
  try {
    const r = await gerarComModelos([{ text: "teste" }], { rota: "conferir-foto", prazo: 10_000 });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.modelo, NOME_RESERVA_GROQ);
    assert.equal(r.texto, '{"ok":true}');
    /* A Groq so foi chamada depois de todos os modelos do Google. */
    const indiceGroq = chamadas.findIndex((u) => u.startsWith(URL_RESERVA_GROQ));
    assert.ok(indiceGroq > 0, "a Groq nao foi chamada");
    assert.ok(
      chamadas.slice(0, indiceGroq).every((u) => u.includes("generativelanguage.googleapis.com")),
      "o Google foi tentado antes da Groq",
    );
    assert.ok(
      chamadas.slice(0, indiceGroq).some((u) => u.includes("gemma")),
      "o Gemma foi tentado antes da Groq",
    );
  } finally {
    restaurarFetch();
    limparChaves();
    preparar();
  }
});

test("Google responde e a reserva Groq nunca e chamada", async () => {
  preparar();
  configurarChaves(true);
  instalarFetch((url) => {
    if (url.startsWith(URL_RESERVA_GROQ)) return groqOk('{"ok":true}');
    if (url.includes("generativelanguage.googleapis.com")) return googleOk('{"ok":true}');
    return resposta(500, {});
  });
  try {
    const r = await gerarComModelos([{ text: "teste" }], { rota: "conferir-foto", prazo: 10_000 });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.doesNotMatch(r.modelo, /groq/);
    assert.equal(
      chamadas.filter((u) => u.startsWith(URL_RESERVA_GROQ)).length,
      0,
      "a Groq nao devia ser chamada",
    );
  } finally {
    restaurarFetch();
    limparChaves();
    preparar();
  }
});

test("sem chave da reserva, ela nunca e chamada mesmo com o Google falhando", async () => {
  preparar();
  configurarChaves(false);
  assert.equal(reservaGroqAtiva(), false);
  instalarFetch((url) => {
    if (url.startsWith(URL_RESERVA_GROQ)) return groqOk('{"ok":true}');
    if (url.includes("generativelanguage.googleapis.com")) return googleFalha();
    return resposta(500, {});
  });
  try {
    const r = await gerarComModelos([{ text: "teste" }], { rota: "conferir-foto", prazo: 10_000 });
    assert.equal(r.ok, false);
    assert.equal(
      chamadas.filter((u) => u.startsWith(URL_RESERVA_GROQ)).length,
      0,
      "a Groq nao devia ser chamada sem chave",
    );
    assert.ok(chamadas.some((u) => u.includes("generativelanguage.googleapis.com")));
  } finally {
    restaurarFetch();
    limparChaves();
    preparar();
  }
});

test("pedido com mais de 3 fotos nao vai para a reserva (limite da Groq)", async () => {
  preparar();
  configurarChaves(true);
  const foto = { inline_data: { mime_type: "image/jpeg", data: "AAAA" } };
  const partes = [
    { text: "teste" },
    foto,
    foto,
    foto,
    foto,
  ];
  instalarFetch((url) => {
    if (url.startsWith(URL_RESERVA_GROQ)) return groqOk('{"ok":true}');
    if (url.includes("generativelanguage.googleapis.com")) return googleFalha();
    return resposta(500, {});
  });
  try {
    const r = await gerarComModelos(partes, { rota: "conferir-foto", prazo: 10_000 });
    assert.equal(r.ok, false);
    assert.equal(
      chamadas.filter((u) => u.startsWith(URL_RESERVA_GROQ)).length,
      0,
      "a Groq nao aceita mais de 3 fotos por pedido",
    );
  } finally {
    restaurarFetch();
    limparChaves();
    preparar();
  }
});

test("sem cota, nada de modelo: nem Google nem Groq sao chamados", async () => {
  preparar();
  configurarChaves(true);
  await marcarRotaEsgotada("conferir-foto");
  instalarFetch((url) => {
    if (url.startsWith(URL_RESERVA_GROQ)) return groqOk('{"ok":true}');
    if (url.includes("generativelanguage.googleapis.com")) return googleOk('{"ok":true}');
    return resposta(500, {});
  });
  try {
    const r = await gerarComModelos([{ text: "teste" }], { rota: "conferir-foto", prazo: 10_000 });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.status, 429);
    assert.equal(chamadas.length, 0, "sem cota, nenhuma chamada de rede");
    /* E a conferencia cai para a resposta calculada (regra). */
    const c = await conferirMesmoProduto(
      { titulo: "Fone JBL Tune 520BT Preto" },
      [{ titulo: "Fone JBL Tune 520BT Preto" }],
    );
    assert.equal(c.ok, true);
    if (!c.ok) return;
    assert.equal(c.modelo, "regra");
    assert.equal(
      chamadas.filter((u) => u.startsWith(URL_RESERVA_GROQ)).length,
      0,
      "a Groq nao devia ser chamada sem cota",
    );
  } finally {
    restaurarFetch();
    limparChaves();
    preparar();
  }
});

test("Groq com 429 de cota diaria sai da fila ate a proxima volta", async () => {
  preparar();
  configurarChaves(true);
  let chamadasGroq = 0;
  instalarFetch((url) => {
    if (url.startsWith(URL_RESERVA_GROQ)) {
      chamadasGroq += 1;
      return resposta(429, { error: { message: "Rate limit reached for model: requests per day" } });
    }
    if (url.includes("generativelanguage.googleapis.com")) return googleFalha();
    return resposta(500, {});
  });
  try {
    const r1 = await gerarComModelos([{ text: "teste" }], { rota: "conferir-foto", prazo: 10_000 });
    assert.equal(r1.ok, false);
    assert.equal(chamadasGroq, 1);
    /* Segunda tentativa: o Google falha de novo, mas a Groq ja esta marcada. */
    const r2 = await gerarComModelos([{ text: "teste" }], { rota: "conferir-foto", prazo: 10_000 });
    assert.equal(r2.ok, false);
    assert.equal(chamadasGroq, 1, "a Groq nao devia ser chamada de novo com a cota diaria esgotada");
  } finally {
    restaurarFetch();
    limparChaves();
    preparar();
  }
});
