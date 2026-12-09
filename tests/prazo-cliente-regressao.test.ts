import { afterEach, describe, expect, test } from "bun:test";
import { enviar, estadoDoPrazo } from "@/lib/prazo-cliente";

const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });

describe("delivery failures remain unknown and retryable", () => {
  test("an omitted item is not cached as an explicit missing date", async () => {
    globalThis.fetch = (async () => Response.json({ prazos: { MLB9911111: null } })) as typeof fetch;
    await enviar("01001000", ["MLB9911111", "MLB9922222"], []);
    expect(estadoDoPrazo("01001000", "MLB9911111").guardado).toBeNull();
    expect(estadoDoPrazo("01001000", "MLB9922222")).toEqual({ guardado: undefined, pedido: false });
  });

  test("a failed HTTP request does not cache missing dates", async () => {
    globalThis.fetch = (async () => new Response(null, { status: 503 })) as typeof fetch;
    await enviar("01001000", ["MLB9933333"], []);
    expect(estadoDoPrazo("01001000", "MLB9933333")).toEqual({ guardado: undefined, pedido: false });
  });

  test("a network failure can recover without reloading", async () => {
    globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
    await enviar("01001000", ["MLB9944444"], []);
    expect(estadoDoPrazo("01001000", "MLB9944444").guardado).toBeUndefined();
    const prazo = { chega_ate: "2026-12-10", tipo: null, custo: 0, frete_gratis: true };
    globalThis.fetch = (async () => Response.json({ prazos: { MLB9944444: prazo } })) as typeof fetch;
    await enviar("01001000", ["MLB9944444"], []);
    expect(estadoDoPrazo("01001000", "MLB9944444").guardado).toEqual(prazo);
  });

  test("an omitted response preserves an already confirmed date", async () => {
    const prazo = { chega_ate: "2026-12-11", tipo: null, custo: 12, frete_gratis: false };
    globalThis.fetch = (async () => Response.json({ prazos: { MLB9955555: prazo } })) as typeof fetch;
    await enviar("01001000", ["MLB9955555"], []);
    globalThis.fetch = (async () => Response.json({ prazos: {} })) as typeof fetch;
    await enviar("01001000", ["MLB9955555"], []);
    expect(estadoDoPrazo("01001000", "MLB9955555").guardado).toEqual(prazo);
  });
});