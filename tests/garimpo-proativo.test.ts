import { describe, expect, test } from "bun:test";

import {
  estadoDoMercadoLivre,
  vereditoDoGarimpo,
} from "@/lib/placar-garimpo";
import {
  chaveProativa,
  economiaNoTotal,
  inicioDoDiaEmSaoPaulo,
  jaPublicadoHoje,
  melhorOpcaoDoDia,
  motivoDeRecusa,
  produtoDaUrl,
  produtoPublicadoNaSemana,
  tipoDoCandidato,
  vereditoProativo,
  type CandidatoProativo,
} from "@/lib/garimpo-proativo";

/* O real vem com espaço fino (NBSP) do toLocaleString. */
const n = (s: string | null | undefined) => String(s ?? "").replace(/\u00a0/g, " ");

const AGORA = Date.parse("2026-12-09T12:00:00-03:00");
const FRESCO = new Date(AGORA - 60 * 60_000).toISOString();
const VELHO = new Date(AGORA - 4 * 3600_000).toISOString();

const candidato = (c: Partial<CandidatoProativo>): CandidatoProativo => ({
  produto: "MLB123",
  categoria: "eletronicos",
  titulo: "Fone de ouvido Bluetooth X100",
  imagem: "https://http2.mlstatic.com/D_1.jpg",
  preco: 200,
  freteGratis: true,
  link: "https://meli.la/abc123",
  loja: "Loja do Fone",
  melhorPreco: 150,
  melhorLink: "https://meli.la/def456",
  melhorLoja: "Loja Mais Barata",
  melhorFreteGratis: true,
  segundaPreco: 210,
  lojasMaisCaras: 3,
  economia: 50,
  vistoEm: FRESCO,
  vezes: 5,
  posicao: 3,
  internacional: false,
  lojaOficial: false,
  nota: { nota: 4.8, total: 20 },
  ...c,
});

describe("escolha da melhor opção do dia por categoria", () => {
  test("escolhe o melhor por custo total entre os candidatos do acervo", () => {
    const a = candidato({ produto: "MLB1", preco: 200, melhorPreco: 150 });
    const b = candidato({ produto: "MLB2", preco: 300, melhorPreco: 260 });
    const c = candidato({ produto: "MLB3", categoria: "games", preco: 500, melhorPreco: 400 });
    const out = melhorOpcaoDoDia([b, a, c], AGORA);
    expect(out.map((x) => x.categoria)).toEqual(["eletronicos", "games"]);
    const eletronicos = out.find((x) => x.categoria === "eletronicos")!;
    expect(eletronicos.candidato.produto).toBe("MLB1");
    expect(eletronicos.tipo).toBe("mesmo");
    expect(eletronicos.economiaTotal).toBe(50);
    expect(out.find((x) => x.categoria === "games")!.economiaTotal).toBe(100);
  });

  test("preço menor no produto perde quando o frete não é grátis confirmado", () => {
    const baratoSemFrete = candidato({
      produto: "MLB1",
      preco: 200,
      melhorPreco: 140,
      melhorFreteGratis: false,
    });
    const maisCaroComFrete = candidato({
      produto: "MLB2",
      preco: 200,
      melhorPreco: 145,
      melhorFreteGratis: true,
    });
    const out = melhorOpcaoDoDia([baratoSemFrete, maisCaroComFrete], AGORA);
    expect(out).toHaveLength(1);
    expect(out[0]!.candidato.produto).toBe("MLB2");
    expect(out[0]!.economiaTotal).toBe(55);
  });

  test("empate no total: vence o mais procurado (menor posição em alta)", () => {
    const a = candidato({ produto: "MLB1", posicao: 8, vezes: 1 });
    const b = candidato({ produto: "MLB2", posicao: 2, vezes: 1 });
    const out = melhorOpcaoDoDia([a, b], AGORA);
    expect(out[0]!.candidato.produto).toBe("MLB2");
  });
});

describe("portões do garimpo-v6 no proativo", () => {
  test("sem frete grátis confirmado, fora", () => {
    const c = candidato({ melhorFreteGratis: false });
    expect(motivoDeRecusa(c, AGORA)).toMatch(/frete/);
    expect(economiaNoTotal(c, "mesmo")).toBeNull();
  });

  test("frete desconhecido (null) também é fora: desconhecido não é grátis", () => {
    expect(motivoDeRecusa(candidato({ melhorFreteGratis: null }), AGORA)).toMatch(/frete/);
  });

  test("sem desconto real no total, fora", () => {
    const c = candidato({ preco: 200, melhorPreco: 195 });
    expect(economiaNoTotal(c, "mesmo")).toBe(5);
    expect(motivoDeRecusa(c, AGORA)).toMatch(/desconto real/);
  });

  test("produto barato: R$ 10 e 20% passam, R$ 10 sem 20% não passam", () => {
    expect(motivoDeRecusa(candidato({ preco: 50, melhorPreco: 40 }), AGORA)).toBeNull();
    expect(motivoDeRecusa(candidato({ preco: 100, melhorPreco: 90 }), AGORA)).toMatch(
      /desconto real/,
    );
  });

  test("exceção de barato não vale com total do comparado desconhecido", () => {
    const c = candidato({ preco: 50, melhorPreco: 40, freteGratis: null });
    expect(motivoDeRecusa(c, AGORA)).toMatch(/desconto real/);
  });

  test("comparação velha (mais de 3 h), fora", () => {
    expect(motivoDeRecusa(candidato({ vistoEm: VELHO }), AGORA)).toMatch(/velha/);
  });

  test("sem link de afiliado da melhor oferta, fora", () => {
    const c = candidato({ melhorLink: "https://www.mercadolivre.com.br/p/MLB123" });
    expect(tipoDoCandidato(c)).toBeNull();
    expect(motivoDeRecusa(c, AGORA)).toMatch(/vantagem/);
  });

  test("importado, fora", () => {
    expect(motivoDeRecusa(candidato({ internacional: true }), AGORA)).toMatch(/importado/);
  });

  test("parece falso, fora", () => {
    expect(motivoDeRecusa(candidato({ titulo: "Fone AirPods réplica 1:1" }), AGORA)).toMatch(
      /falso/,
    );
  });

  test("nota baixa, fora; sem nota, só loja oficial", () => {
    expect(motivoDeRecusa(candidato({ nota: { nota: 4.2, total: 100 } }), AGORA)).toMatch(/nota/);
    expect(motivoDeRecusa(candidato({ nota: null }), AGORA)).toMatch(/nota/);
    expect(motivoDeRecusa(candidato({ nota: null, lojaOficial: true }), AGORA)).toBeNull();
  });

  test("preço muito abaixo da mediana, fora", () => {
    const c = candidato({ preco: 400, melhorPreco: 250, segundaPreco: 380 });
    expect(motivoDeRecusa(c, AGORA)).toMatch(/mediana/);
  });

  test("preço impossível (menos da metade do comparado), fora", () => {
    const c = candidato({ preco: 400, melhorPreco: 150, segundaPreco: 390 });
    expect(motivoDeRecusa(c, AGORA)).toMatch(/impossivel/);
  });

  test("candidato válido passa em todos os portões", () => {
    expect(motivoDeRecusa(candidato({}), AGORA)).toBeNull();
  });
});

describe("o próprio anúncio já no menor preço", () => {
  const menor = (c: Partial<CandidatoProativo> = {}) =>
    candidato({
      melhorPreco: null,
      melhorLink: null,
      melhorFreteGratis: null,
      preco: 100,
      segundaPreco: 150,
      lojasMaisCaras: 3,
      economia: null,
      ...c,
    });

  test("vira 'menor' com economia no total contra a 2ª loja", () => {
    const c = menor();
    expect(tipoDoCandidato(c)).toBe("menor");
    expect(economiaNoTotal(c, "menor")).toBe(50);
    expect(motivoDeRecusa(c, AGORA)).toBeNull();
    const out = melhorOpcaoDoDia([c], AGORA);
    expect(out[0]!.tipo).toBe("menor");
    expect(out[0]!.economiaTotal).toBe(50);
  });

  test("com menos de 2 lojas mais caras, não é 'menor'", () => {
    expect(tipoDoCandidato(menor({ lojasMaisCaras: 1 }))).toBeNull();
  });
});

describe("veredito pelo placar do garimpo", () => {
  test("economia no custo total, com o título do placar", () => {
    const c = candidato({});
    const v = vereditoProativo(c, "mesmo");
    expect(v.tipo).toBe("economia");
    if (v.tipo !== "economia") return;
    expect(v.economia).toBe(50);
    expect(n(v.titulo)).toBe("Economize R$ 50,00 no total no Mercado Livre!");
    expect(n(v.subtitulo)).toBe(
      "Mesmo produto, conferido pela foto. R$ 150,00 no total (produto R$ 150,00, frete grátis).",
    );
  });

  test("a busca do Mercado Livre (não conferida) continua fora do veredito", () => {
    const ml = estadoDoMercadoLivre("pronto", [
      { nome: "Fone X100", preco: 120, imagem: null, url: "https://www.mercadolivre.com.br/p/MLB1" },
    ]);
    expect(vereditoDoGarimpo(200, [ml]).tipo).toBe("nenhum");
  });
});

describe("sem candidato válido, não publica", () => {
  test("lista vazia não escolhe nada", () => {
    expect(melhorOpcaoDoDia([], AGORA)).toEqual([]);
  });

  test("todos barrados não escolhem nada", () => {
    const out = melhorOpcaoDoDia(
      [candidato({ melhorFreteGratis: false }), candidato({ vistoEm: VELHO })],
      AGORA,
    );
    expect(out).toEqual([]);
  });

  test("sem categoria, fora", () => {
    expect(melhorOpcaoDoDia([candidato({ categoria: "" })], AGORA)).toEqual([]);
  });
});

describe("deduplicação: 1 vez por dia por categoria, 1 vez em 7 dias por produto", () => {
  test("segunda chamada no mesmo dia não republica a categoria", () => {
    const chave = chaveProativa("eletronicos", "MLB123", "https://meli.la/def456");
    expect(jaPublicadoHoje([chave], "eletronicos")).toBe(true);
    expect(jaPublicadoHoje([chave], "games")).toBe(false);
    expect(jaPublicadoHoje([], "eletronicos")).toBe(false);
  });

  test("mesmo produto não republica dentro de 7 dias, nem em outra categoria", () => {
    const chave = chaveProativa("games", "MLB123", "https://meli.la/def456");
    expect(produtoPublicadoNaSemana([chave], "MLB123")).toBe(true);
    expect(produtoPublicadoNaSemana([chave], "MLB999")).toBe(false);
    expect(produtoPublicadoNaSemana([], "MLB123")).toBe(false);
  });

  test("a chave separa o proativo do reativo", () => {
    expect(chaveProativa("eletronicos", "MLB123", "https://meli.la/def456")).toBe(
      "proativo:eletronicos:MLB123|https://meli.la/def456",
    );
  });

  test("início do dia em São Paulo é meia-noite -03:00", () => {
    expect(inicioDoDiaEmSaoPaulo(AGORA)).toBe("2026-12-09T03:00:00.000Z");
  });
});

describe("endereço do produto", () => {
  test("extrai o MLB do endereço do catálogo", () => {
    expect(
      produtoDaUrl("https://www.mercadolivre.com.br/p/MLB12345678?pdp_filters=item_id%3AMLB987"),
    ).toBe("MLB12345678");
    expect(produtoDaUrl(null)).toBeNull();
    expect(produtoDaUrl("https://example.com/x")).toBeNull();
  });
});
