import { describe, expect, test } from "bun:test";
import { decisaoDaTela, opcoesDaAnalise } from "@/lib/ajudar-escolher";

/* Hoje fixo (09/12/2026) para as frases de entrega não dependerem do dia. */
const HOJE = "2026-12-09";

const loja = (
  vendedor: string,
  final: number,
  prazoAte?: string | null,
  extra: Record<string, unknown> = {},
) => ({
  vendedor,
  final,
  freteGratis: true,
  link: `https://meli.la/1${vendedor}`,
  ...(prazoAte ? { prazoAte } : {}),
  ...extra,
});

const analise = (outras: unknown[], prazoColado?: string | null) => ({
  titulo: "Fone de ouvido Bluetooth",
  preco: 100,
  freteGratis: true,
  ...(prazoColado ? { prazoAte: prazoColado } : {}),
  outrasLojas: outras,
});

const decidir = (outras: unknown[], prazoColado?: string | null) =>
  decisaoDaTela(
    opcoesDaAnalise(analise(outras, prazoColado), "https://meli.la/1COLADO"),
    null,
    null,
    HOJE,
  );

describe("prazo como desempate", () => {
  test("totais dentro de R$ 0,50: vence quem chega antes", () => {
    const d = decidir(
      [
        loja("LOJAA", 100.3, "2026-12-11"),
        loja("LOJAB", 100.4, "2026-12-15"),
      ],
      "2026-12-20",
    );
    expect(d.melhorMesmo?.loja).toBe("LOJAA");
    expect(d.segundaOpcao?.loja).toBe("LOJAB");
    expect(d.segundaChegaDiasAntes).toBeNull();
  });

  test("mais barata vence acima de R$ 0,50 mesmo chegando depois", () => {
    const d = decidir([loja("LOJAA", 90, "2026-12-30")], "2026-12-11");
    expect(d.melhorMesmo?.loja).toBe("LOJAA");
    /* A segunda (o colado) chega 19 dias antes: fica registrado. */
    expect(d.segundaChegaDiasAntes).toBe(19);
    expect(d.segundaOpcao?.tipo).toBe("colado");
  });

  test("sem prazo dos dois lados, o colado fica", () => {
    const d = decidir([loja("LOJAA", 100.3)]);
    expect(d.melhorMesmo?.tipo).toBe("colado");
  });

  test("prazo só de um lado não desempata", () => {
    const d = decidir([loja("LOJAA", 100.3, "2026-12-11")]);
    expect(d.melhorMesmo?.tipo).toBe("colado");
  });
});

describe("frase de motivo, sempre", () => {
  test("empate no total: motivo cita que chega antes", () => {
    const d = decidir(
      [
        loja("LOJAA", 100.3, "2026-12-11"),
        loja("LOJAB", 100.4, "2026-12-15"),
      ],
      "2026-12-20",
    );
    expect(d.motivo).toContain("Mesmo total que a segunda opção");
    expect(d.motivo).toContain("chega 4 dias antes");
    expect(d.motivo).toContain("com frete grátis");
    expect(d.motivo).toContain("entrega em 2 dias");
    expect(d.motivoSegunda).toBe("Empatou no total, mas chega 4 dias depois.");
  });

  test("mais barata: motivo cita a diferença no total", () => {
    const d = decidir([loja("LOJAA", 90, "2026-12-30")], "2026-12-11");
    expect(d.motivo).toContain("R$ 10,00 mais barato no total que a segunda opção");
    expect(d.motivo).toContain("entrega em 21 dias");
    expect(d.motivoSegunda).toBe("Perdeu por R$ 10,00 no total.");
  });

  test("derrota por frete: mesmo preço no produto, total maior", () => {
    const d = decidir([
      loja("LOJAA", 100, null, { freteGratis: false, custoFrete: 12 }),
    ]);
    expect(d.melhorMesmo?.tipo).toBe("colado");
    expect(d.segundaOpcao?.loja).toBe("LOJAA");
    expect(d.motivo).toContain("R$ 12,00 mais barato no total que a segunda opção");
    expect(d.motivoSegunda).toBe("Perdeu por R$ 12,00 de frete.");
  });

  test("opção única também tem frase de motivo", () => {
    const d = decidir([]);
    expect(d.motivo).toContain("R$ 100,00");
    expect(d.segundaOpcao).toBeNull();
    expect(d.motivoSegunda).toBeNull();
  });
});
