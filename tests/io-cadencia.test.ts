import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const ler = (p: string) =>
  readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// 10/12/2026: Disk IO do banco em 77% — a cadência das rotinas pesadas foi
// espaçada (crons) e o polling ocioso da extensão cortado. Estes testes
// travam os valores para ninguém voltar ao ritmo antigo sem querer.
test("io: migration espaça os crons pesados e alarga o guarda da RPC", () => {
  const sql = ler("../supabase/migrations/20261210040000_io_cadencia.sql");
  expect(sql).toContain("cron.schedule('avaliacoes-ofertas', '*/30 * * * *'");
  expect(sql).toContain("cron.schedule('links-refazer', '*/10 * * * *'");
  expect(sql).toContain("cron.schedule('operacao-classificar', '7-59/30 * * * *'");
  expect(sql).toContain("interval '60 minutes'");
  expect(sql).not.toContain("'*/15 * * * *'");
  expect(sql).not.toContain("interval '30 minutes'");
});

test("io: vigiarFila dorme 10 s entre conferências (era 4 s)", () => {
  const src = ler("../extensao/background.js");
  const trecho = src.slice(
    src.indexOf("async function vigiarFila"),
    src.indexOf("/* ACOMPANHAR PRECO"),
  );
  expect(trecho).toContain("sleep(10000)");
  expect(trecho).not.toContain("sleep(4000)");
});

test("io: painel de alertas recarrega a cada 5 min e pausa com a aba oculta", () => {
  const src = ler("../src/components/painel/PainelAlertasPreco.tsx");
  expect(src).toContain("300000");
  expect(src).toContain("document.hidden");
  expect(src).not.toContain("carregar(), 60000");
});

function carregarAvaliacoes(store: Record<string, any>, deps: Record<string, any>) {
  const src = ler("../extensao/background.js");
  const trecho = src.slice(
    src.indexOf("let lendoAvaliacoes = false;"),
    src.indexOf("async function lerAvaliacoesDoAnuncio"),
  );
  const chrome = {
    runtime: { getManifest: () => ({ version: "teste" }) },
    storage: {
      local: {
        get: async (k: string | string[]) =>
          Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in store).map((x) => [x, store[x]])),
        set: async (o: Record<string, unknown>) => Object.assign(store, o),
      },
    },
  };
  return new Function(
    "chrome", "Date", "atendendo", "freioLigado", "avaliacoesPendentes",
    "lerAvaliacoesDoAnuncio", "puxarFreio", "gravarAvaliacoes", "gravarDiagnostico", "sleep",
    trecho + "; return atualizarAvaliacoes;",
  )(
    chrome,
    deps.Date,
    false,
    async () => false,
    deps.avaliacoesPendentes,
    deps.lerAvaliacoesDoAnuncio,
    async () => {},
    deps.gravarAvaliacoes ?? (async () => 1),
    async () => {},
    async () => {},
  );
}

test("io: fila de avaliações vazia silencia a RPC por 10 min", async () => {
  const store: Record<string, any> = { sincToken: "tok" };
  let agora = 1_000_000_000;
  let chamadas = 0;
  const atualizar = carregarAvaliacoes(store, {
    Date: { now: () => agora },
    avaliacoesPendentes: async () => { chamadas++; return []; },
    lerAvaliacoesDoAnuncio: async () => ({ registro: {}, diag: { res: "ok" } }),
  });
  await atualizar();
  expect(chamadas).toBe(1);
  expect(store.avaliacoesVaziaAte).toBe(agora + 10 * 60e3);
  /* 1 min depois: passou o guarda de 50 s, mas o silêncio de 10 min segura. */
  agora += 60e3;
  await atualizar();
  expect(chamadas).toBe(1);
  /* 11 min depois: a fila é consultada de novo. */
  agora += 10 * 60e3;
  await atualizar();
  expect(chamadas).toBe(2);
});

test("io: fila com item limpa o silêncio e grava a leitura", async () => {
  const store: Record<string, any> = { sincToken: "tok", avaliacoesVaziaAte: 1 };
  const agora = 1_000_000_000;
  let gravadas = 0;
  const atualizar = carregarAvaliacoes(store, {
    Date: { now: () => agora },
    avaliacoesPendentes: async () => [{ item: "MLB123456", url: "https://x", origem: "vitrine" }],
    lerAvaliacoesDoAnuncio: async () => ({ registro: { item: "MLB123456" }, diag: { res: "ok" } }),
    gravarAvaliacoes: async () => { gravadas++; return 1; },
  });
  await atualizar();
  expect(gravadas).toBe(1);
  expect(store.avaliacoesVaziaAte).toBe(0);
});
