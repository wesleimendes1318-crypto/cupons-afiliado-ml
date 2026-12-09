/* AJUDA PARA ESCOLHER (Weslei, 28/09): pesa valor, características,
   vantagens e diferenças de cada produto encontrado contra o anúncio que o
   cliente colou e aponta a melhor escolha. Só entram opções com o link de
   afiliado do Weslei, e o botão da resposta leva a esse link. Sem modelo
   (cota, fora do ar), a escolha é calculada: nunca fica sem resposta. */

import { custoTotalDaOferta } from "@/lib/internacional";
import {
  custoBeneficio,
  notaDeAlternativa,
  podeSerAlternativa,
  rotuloDaUnidade,
} from "@/lib/alternativa";
import { baixarFoto, gerarComModelos, lerJson } from "@/lib/conferir-produto";
import { mudaCompleta } from "@/lib/ficha";
import { qualidadeAceita, qualidadeDoParecido } from "@/lib/qualidade";
import { perguntarAoLlm } from "@/lib/cheaper-inference";
import { ehLinkDeAfiliado, soAfiliado } from "@/lib/afiliado";
import { obterHojeBrasilia } from "@/lib/prazo-entrega";
import { avaliacoesValidas, type Avaliacoes } from "@/lib/avaliacoes";
import { seguraParaRecomendar } from "@/lib/recomendacao-segura";

type Detalhes = {
  caracteristicas?: { nome: string; valor: string }[];
  destaques?: string[];
  descricao?: string | null;
} | null;

type Bruto = Record<string, unknown>;

export type Opcao = {
  n: number;
  tipo: "colado" | "mesmo" | "parecido";
  titulo: string;
  loja: string | null;
  preco: number;
  freteGratis: boolean | null;
  /* Frete para o CEP do cliente, quando simulado (02/10). */
  custoFrete?: number | null;
  /* Data limite da entrega (YYYY-MM-DD, a mais tardia da faixa da opção de
     envio mais rápida) lida na análise (aplicarPrazo, 09/12/2026). Sem ela,
     o prazo não desempata: nunca se afirma que uma opção chega antes sem a
     data dos dois lados. */
  prazoAte?: string | null;
  /* Envio internacional e tributos lidos (01/11): sem tributos, sem custo. */
  internacional?: boolean | null;
  tributosEstimados?: number | null;
  lojaOficial: boolean;
  link: string;
  muda: string | null;
  vantagem: string | null;
  semelhanca: number | null;
  mesmaFoto: boolean;
  /* Veredito de qualidade da conferência (05/10): superior | equivalente |
     inferior | incerta. A regra final é qualidadeDoParecido. */
  qualidade?: string | null;
  qualidadeMotivo?: string | null;
  desvantagens?: string[] | null;
  detalhes: Detalhes;
  /* Avaliação das pessoas lida no anúncio (10/10): { nota, total }. */
  avaliacoes?: Avaliacoes | null;
  /* Foto do anúncio e { cheio, pix, parcelas } lidos na página (28/09). */
  imagem: string | null;
  precos: Bruto | null;
};

export type Ajuda = {
  escolha: Opcao;
  resumo: string;
  pontos: {
    n: number;
    titulo: string;
    loja: string | null;
    preco: number;
    aFavor: string;
    contra: string;
  }[];
  calculada: boolean;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function opcaoDoColado(
  a: Bruto,
  titulo: string,
  preco: number,
  link: string,
  detalhes: Detalhes | null,
): Opcao {
  return {
    n: 0,
    tipo: "colado",
    titulo,
    loja: txt(a["vendedor"]),
    preco,
    freteGratis: (a["freteGratis"] as boolean | null) ?? null,
    custoFrete: num(a["custoFrete"]),
    prazoAte: txt(a["prazoAte"]),
    internacional: (a["internacional"] as boolean | null) ?? null,
    tributosEstimados: num(a["tributosEstimados"]),
    lojaOficial: a["lojaOficial"] === true,
    avaliacoes: avaliacoesValidas(a["avaliacoes"]),
    link,
    muda: null,
    vantagem: null,
    semelhanca: 100,
    mesmaFoto: true,
    detalhes,
    imagem: txt(a["imagem"]),
    precos: (a["precos"] as Bruto) ?? null,
  };
}

/** O anúncio enviado que ficou SEM link de afiliado (o link da ficha foi
 *  descartado, 10/10, ou a geração falhou): só para comparar preço, nunca
 *  vira botão (link vazio). O link de compra sai no clique, no site. */
export function enviadoSemLink(a: Bruto, opcoes: Opcao[]): Opcao | null {
  if (opcoes.some((o) => o.tipo === "colado")) return null;
  const preco = num(a["preco"]);
  if (preco == null) return null;
  const titulo = txt(a["titulo"]) ?? "Produto do link colado";
  return opcaoDoColado(a, titulo, preco, "", (a["detalhes"] as Detalhes) ?? null);
}

/** Opções com link de afiliado próprio: o anúncio colado, as lojas do mesmo
 *  produto e os parecidos mais próximos. */
export function opcoesDaAnalise(a: Bruto, linkColado: string | null): Opcao[] {
  const out: Opcao[] = [];
  const titulo = txt(a["titulo"]) ?? "Produto do link colado";
  const detalhesColado = (a["detalhes"] as Detalhes) ?? null;
  const preco = num(a["preco"]);
  if (preco != null && ehLinkDeAfiliado(linkColado) && a["linkFalhou"] !== true) {
    out.push(opcaoDoColado(a, titulo, preco, linkColado, detalhesColado));
  }
  const vistos = new Set(out.map((o) => o.link));
  const mesmo = [
    ...((a["outrasLojas"] as Bruto[] | undefined) ?? []),
    ...((a["referencias"] as Bruto[] | undefined) ?? []),
  ];
  for (const o of mesmo) {
    const link = soAfiliado(o["link"]);
    const p = num(o["final"]) ?? num(o["preco"]);
    if (
      !link ||
      p == null ||
      o["semAfiliado"] === true ||
      o["mesmaPagina"] === true ||
      vistos.has(link)
    )
      continue;
    vistos.add(link);
    out.push({
      n: out.length,
      tipo: "mesmo",
      titulo,
      loja: txt(o["vendedor"]),
      preco: p,
      freteGratis: (o["freteGratis"] as boolean | null) ?? null,
      custoFrete: num(o["custoFrete"]),
      prazoAte: txt(o["prazoAte"]),
      internacional: (o["internacional"] as boolean | null) ?? null,
      tributosEstimados: num(o["tributosEstimados"]),
      lojaOficial: o["lojaOficial"] === true,
      avaliacoes: avaliacoesValidas(o["avaliacoes"]),
      link,
      muda: null,
      vantagem: null,
      semelhanca: 100,
      mesmaFoto: false,
      detalhes: (o["detalhes"] as Detalhes) ?? null,
      imagem: txt(o["imagem"]),
      precos: (o["precos"] as Bruto) ?? null,
    });
  }
  const parecidos = [...((a["parecidos"] as Bruto[] | undefined) ?? [])]
    .filter(
      (p) => ehLinkDeAfiliado(p["link"]) && num(p["preco"]) != null && p["semAfiliado"] !== true,
    )
    .sort(
      (x, y) =>
        (num(y["semelhanca"]) ?? (y["mesmaFoto"] === true ? 90 : 0)) -
          (num(x["semelhanca"]) ?? (x["mesmaFoto"] === true ? 90 : 0)) ||
        (num(x["preco"]) ?? 0) - (num(y["preco"]) ?? 0),
    )
    .slice(0, 5);
  for (const p of parecidos) {
    const link = txt(p["link"]) as string;
    if (vistos.has(link)) continue;
    vistos.add(link);
    out.push({
      n: out.length,
      tipo: "parecido",
      titulo: txt(p["titulo"]) ?? "Produto parecido",
      loja: txt(p["vendedor"]),
      preco: num(p["preco"]) as number,
      freteGratis: (p["freteGratis"] as boolean | null) ?? null,
      custoFrete: num(p["custoFrete"]),
      prazoAte: txt(p["prazoAte"]),
      internacional: (p["internacional"] as boolean | null) ?? null,
      tributosEstimados: num(p["tributosEstimados"]),
      lojaOficial: p["lojaOficial"] === true || p["daBuscaOficial"] === true,
      avaliacoes: avaliacoesValidas(p["avaliacoes"]),
      link,
      muda: mudaCompleta(txt(p["muda"]), detalhesColado, (p["detalhes"] as Detalhes) ?? null),
      vantagem: txt(p["vantagem"]),
      semelhanca: num(p["semelhanca"]),
      mesmaFoto: p["mesmaFoto"] === true,
      qualidade: txt(p["qualidade"]),
      qualidadeMotivo: txt(p["qualidadeMotivo"]),
      desvantagens: Array.isArray(p["desvantagens"])
        ? (p["desvantagens"] as unknown[]).map((d) => String(d ?? "")).filter(Boolean)
        : null,
      detalhes: (p["detalhes"] as Detalhes) ?? null,
      imagem: txt(p["imagem"]),
      precos: (p["precos"] as Bruto) ?? null,
    });
  }
  return out.slice(0, 12);
}

const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Melhor preço do MESMO produto e Melhor alternativa, pela MESMA regra da
 *  tela (BuscaPorLink: recomendada + alternativa). Coerência (Weslei, 02/10,
 *  pedido 550: a tela destacava a alternativa de R$ 4.223 e a análise
 *  indicava o anúncio de R$ 5.051,58): a análise nunca contradiz a tela. */
/** Total que o cliente paga: produto + frete para o CEP (quando simulado);
 *  frete pago sem valor conhecido: null. Mesma conta da tela. */
export function totalDaOpcao(o: Opcao): number | null {
  return custoTotalDaOferta({
    final: o.preco,
    freteGratis: o.freteGratis === false ? false : true,
    custoFrete: o.custoFrete ?? null,
    internacional: o.internacional ?? null,
    tributosEstimados: o.tributosEstimados ?? null,
  });
}

const MARGEM_DESEMPATE = 0.5;

/** Dias entre duas datas YYYY-MM-DD (b - a); null sem as duas datas válidas. */
function diasEntre(a: string | null | undefined, b: string | null | undefined): number | null {
  if (!a || !b) return null;
  const ta = new Date(`${a}T00:00:00Z`).getTime();
  const tb = new Date(`${b}T00:00:00Z`).getTime();
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return null;
  return Math.round((tb - ta) / 86400000);
}

/** Ordem do veredito (09/12/2026): custo total primeiro (margem R$ 0,50);
    dentro da margem, chega antes; sem o prazo conhecido dos dois lados, o
    prazo não desempata e vale a loja oficial. */
function compararPeloVeredito(x: Opcao, y: Opcao): number {
  /* Total desconhecido (frete pago sem valor, internacional sem tributos)
     vai por último: nunca ordena como se o preço do produto fosse o total. */
  const tx = totalDaOpcao(x) ?? Infinity;
  const ty = totalDaOpcao(y) ?? Infinity;
  const d = tx - ty;
  if (Math.abs(d) >= MARGEM_DESEMPATE) return d;
  const px = x.prazoAte ?? null;
  const py = y.prazoAte ?? null;
  if (px && py && px !== py) return px < py ? -1 : 1;
  return Number(y.lojaOficial) - Number(x.lojaOficial);
}

/** O "mesmo" tira a melhor opção do anúncio de referência quando é R$ 0,50+
    mais barato no total ou, empatado no total, chega antes (só com o prazo
    dos dois lados conhecido). Sem prazo dos dois lados, a referência fica. */
function mesmoVenceReferencia(m: Opcao, ref: Opcao | null): boolean {
  if (!ref) return true;
  const tm = totalDaOpcao(m) ?? m.preco;
  const tr = totalDaOpcao(ref) ?? ref.preco;
  const d = tr - tm;
  if (d >= MARGEM_DESEMPATE) return true;
  if (d <= -MARGEM_DESEMPATE) return false;
  const pm = m.prazoAte ?? null;
  const pr = ref.prazoAte ?? null;
  return Boolean(pm && pr && pm < pr);
}

/** Frase calculada da melhor opção, sempre com os mesmos números da decisão:
    diferença no total contra a segunda opção, frete e prazo. Sem modelo. */
function fraseDoMotivo(v: Opcao, s: Opcao | null, hoje: string): string {
  /* Total só quando confirmado dos dois lados (frete pago sem valor ou
     internacional sem tributos lidos não têm total): sem ele, a diferença é
     no produto, nunca "no total" com o preço do produto. */
  const tvTotal = totalDaOpcao(v);
  const tsTotal = s ? totalDaOpcao(s) : null;
  const noTotal = s == null ? tvTotal != null : tvTotal != null && tsTotal != null;
  const tv = tvTotal ?? v.preco;
  const partes: string[] = [];
  let citouOficial = false;
  if (s) {
    const ts = tsTotal ?? s.preco;
    const dif = Math.round((ts - tv) * 100) / 100;
    const onde = noTotal ? "no total" : "no produto";
    if (dif >= MARGEM_DESEMPATE) {
      partes.push(`${moeda(dif)} mais barato ${onde} que a segunda opção`);
    } else if (dif <= -MARGEM_DESEMPATE) {
      partes.push(`${moeda(-dif)} a mais ${onde} que a segunda opção`);
      const vant = (v.vantagem ?? "").trim();
      if (vant) partes.push(`mas ${vant.slice(0, 100)}`);
    } else {
      /* diasEntre(v, s) > 0 = a vencedora chega antes que a segunda. */
      const antes = diasEntre(v.prazoAte ?? null, s.prazoAte ?? null);
      const mesmo = noTotal ? "mesmo total" : "mesmo preço";
      if (antes != null && antes > 0) {
        partes.push(
          `${mesmo} que a segunda opção, mas chega ${antes === 1 ? "1 dia" : `${antes} dias`} antes`,
        );
      } else if (v.lojaOficial && !s.lojaOficial) {
        partes.push(`${mesmo} que a segunda opção, escolhido por ser loja oficial`);
        citouOficial = true;
      } else {
        partes.push(`${mesmo} que a segunda opção`);
      }
    }
  } else {
    partes.push(
      noTotal
        ? `melhor total entre as opções comparadas: ${moeda(tv)}`
        : `melhor preço entre as opções comparadas: ${moeda(tv)}`,
    );
  }
  if (v.freteGratis === true) partes.push("com frete grátis");
  else if (v.freteGratis === false && v.custoFrete != null)
    partes.push(`com frete de ${moeda(v.custoFrete)}`);
  const dias = diasEntre(hoje, v.prazoAte ?? null);
  if (dias != null && dias >= 0)
    partes.push(dias === 0 ? "entrega hoje" : `entrega em ${dias === 1 ? "1 dia" : `${dias} dias`}`);
  if (v.lojaOficial && !citouOficial) partes.push("vendido pela loja oficial");
  const frase = partes.join(", ") + ".";
  return frase.charAt(0).toUpperCase() + frase.slice(1);
}

/** Motivo da derrota da segunda opção, com os mesmos números da decisão. */
function fraseDaDerrota(v: Opcao, s: Opcao): string {
  /* Mesma base do motivo: total só com os dois confirmados; sem ele, a
     diferença é no produto. */
  const tvTotal = totalDaOpcao(v);
  const tsTotal = totalDaOpcao(s);
  const noTotal = tvTotal != null && tsTotal != null;
  const tv = tvTotal ?? v.preco;
  const ts = tsTotal ?? s.preco;
  const dif = Math.round((ts - tv) * 100) / 100;
  /* diasEntre(v, s) > 0 = a segunda chega depois que a vencedora. */
  const atraso = diasEntre(v.prazoAte ?? null, s.prazoAte ?? null);
  const diasAtraso =
    atraso != null && atraso > 0 ? (atraso === 1 ? "1 dia" : `${atraso} dias`) : null;
  if (dif >= MARGEM_DESEMPATE) {
    const difPreco = Math.round((s.preco - v.preco) * 100) / 100;
    if (
      noTotal &&
      Math.abs(difPreco) < MARGEM_DESEMPATE &&
      !v.internacional &&
      !s.internacional
    )
      return `Perdeu por ${moeda(dif)} de frete${diasAtraso ? ` e chega ${diasAtraso} depois` : ""}.`;
    return `Perdeu por ${moeda(dif)} ${noTotal ? "no total" : "no produto"}${diasAtraso ? ` e chega ${diasAtraso} depois` : ""}.`;
  }
  if (dif <= -MARGEM_DESEMPATE)
    return `Custa ${moeda(-dif)} a menos ${noTotal ? "no total" : "no produto"}, mas perde no custo-benefício para a melhor opção${diasAtraso ? ` e chega ${diasAtraso} depois` : ""}.`;
  if (diasAtraso)
    return `Empatou ${noTotal ? "no total" : "no produto"}, mas chega ${diasAtraso} depois.`;
  if (v.lojaOficial && !s.lojaOficial)
    return `Empatou ${noTotal ? "no total" : "no produto"} e no prazo, mas não é loja oficial.`;
  return `Empatou ${noTotal ? "no total" : "no produto"} com a melhor opção.`;
}

export function decisaoDaTela(
  opcoes: Opcao[],
  enviado: Opcao | null = null,
  /* Custo de cada oferta do mesmo produto (custosDoMesmoProduto da análise);
     sem ele, o das opções. Base da régua de recomendação segura. */
  precos: number[] | null = null,
  /* Dia de hoje (YYYY-MM-DD, Brasília) para a frase de entrega; sem ele, o
     dia de hoje. Só serve ao texto do motivo, nunca à escolha. */
  hoje: string | null = null,
) {
  const colado = opcoes.find((o) => o.tipo === "colado") ?? null;
  const precosMesmo =
    precos ??
    [...opcoes.filter((o) => o.tipo !== "parecido"), ...(enviado ? [enviado] : [])].map(
      (o) => totalDaOpcao(o) ?? o.preco,
    );
  /* Anúncio enviado sem link (enviadoSemLink): entra só como referência de
     preço; vencendo, melhorMesmo fica null e a compra é pelo site. */
  const ref = colado ?? enviado;
  /* Mesmo produto que vence a referência: R$ 0,50+ mais barato no total ou,
     empatado no total, chegando antes; com o veto de confiança. Nenhum: o
     próprio colado. */
  const mesmo = opcoes
    .filter(
      (o) =>
        o.tipo === "mesmo" &&
        totalDaOpcao(o) != null &&
        /* Segurança de quem compra (Weslei, 18/10): mesma régua da tela. */
        seguraParaRecomendar({ ...o, preco: totalDaOpcao(o) }, precosMesmo),
    )
    .sort(compararPeloVeredito);
  const melhorMesmo =
    mesmo.find((m) => mesmoVenceReferencia(m, ref)) ??
    colado ??
    (enviado
      ? null
      : opcoes
          .filter((o) => o.tipo !== "parecido")
          .sort((x, y) => (totalDaOpcao(x) ?? Infinity) - (totalDaOpcao(y) ?? Infinity))[0]) ??
    null;
  const tituloColado = ref?.titulo ?? null;
  const referencia = melhorMesmo ?? enviado;
  const base = {
    preco: referencia ? (totalDaOpcao(referencia) ?? referencia.preco) : null,
    titulo: tituloColado,
  };
  const nota = (o: Opcao) =>
    notaDeAlternativa(o, tituloColado) - (podeSerAlternativa(o, base).cb ? 5 : 0);
  const alternativa =
    referencia == null
      ? null
      : (opcoes
          .filter(
            (o) =>
              o.tipo === "parecido" &&
              o.freteGratis !== false &&
              ((o.semelhanca ?? 0) >= 85 || o.mesmaFoto) &&
              podeSerAlternativa(o, base).ok &&
              /* Premissa (05/10): qualidade equivalente ou superior. */
              qualidadeAceita(
                qualidadeDoParecido(o, { titulo: tituloColado, detalhes: ref?.detalhes }),
              ),
          )
          .sort((x, y) => nota(y) - nota(x) || x.preco - y.preco)[0] ?? null);
  /* Melhor opção (a que a tela coroa) e a segunda opção, com a frase do
     motivo e o motivo da derrota, calculados dos mesmos números. */
  const vencedora = alternativa ?? melhorMesmo ?? opcoes[0] ?? null;
  const segundaOpcao: Opcao | null =
    vencedora == null
      ? null
      : alternativa
        ? (melhorMesmo ?? enviado ?? null)
        : [
            ...(colado && colado !== vencedora ? [colado] : []),
            ...(enviado && enviado !== vencedora ? [enviado] : []),
            ...mesmo.filter((m) => m !== vencedora),
          ].sort(compararPeloVeredito)[0] ?? null;
  const diaHoje = hoje ?? obterHojeBrasilia();
  const motivo = vencedora ? fraseDoMotivo(vencedora, segundaOpcao, diaHoje) : null;
  const motivoSegunda =
    vencedora && segundaOpcao ? fraseDaDerrota(vencedora, segundaOpcao) : null;
  /* Quantos dias antes a segunda opção chega (só com o prazo dos dois
     lados): para a tela mostrar "chega em X dias a mais" na vencedora. */
  const atrasoSegunda =
    vencedora && segundaOpcao
      ? diasEntre(segundaOpcao.prazoAte ?? null, vencedora.prazoAte ?? null)
      : null;
  const segundaChegaDiasAntes = atrasoSegunda != null && atrasoSegunda > 0 ? atrasoSegunda : null;
  return {
    colado,
    melhorMesmo,
    alternativa,
    motivo,
    segundaOpcao,
    motivoSegunda,
    segundaChegaDiasAntes,
  };
}

/** Escolha calculada (e a que vale na tela): a Melhor alternativa quando há
 *  (mais barata, muito parecida, sem frete pago, sem "vem menos"); senão o
 *  mesmo produto mais barato. O resumo sempre cita a outra opção. */
export function escolhaCalculada(opcoes: Opcao[], precos: number[] | null = null): Ajuda | null {
  /* Mesma base da régua do bot (custosDoMesmoProduto da análise): sem ela,
     a mediana da recomendação segura usa só as opções com link. */
  const { colado, melhorMesmo, alternativa } = decisaoDaTela(opcoes, null, precos);
  const escolha = alternativa ?? melhorMesmo ?? opcoes[0];
  if (!escolha) return null;
  const frasesDoMesmo = (o: Opcao) =>
    [
      o.tipo === "colado"
        ? `o anúncio que você colou, ${moeda(o.preco)}`
        : `${o.loja ?? "outra loja"}, ${moeda(o.preco)}`,
      o.freteGratis === true ? "com frete grátis" : null,
      o.freteGratis === false && totalDaOpcao(o) != null
        ? `frete de ${moeda(o.custoFrete as number)} à parte, total ${moeda(totalDaOpcao(o) as number)}`
        : null,
      o.lojaOficial ? "loja oficial" : null,
    ]
      .filter(Boolean)
      .join(", ");
  let resumo: string;
  if (alternativa && melhorMesmo) {
    /* Economia contra o anúncio colado, no produto (Weslei, 03/10: "a
       diferença é comparada com o original"; ajuste global). */
    /* Custo real (03/10): com frete conhecido, produto + frete dos dois. */
    const tC = colado ? totalDaOpcao(colado) : null;
    const tA = totalDaOpcao(alternativa);
    const comFrete =
      tC != null &&
      tA != null &&
      ((colado?.freteGratis === false && (colado?.custoFrete ?? 0) > 0) ||
        (alternativa.freteGratis === false && (alternativa.custoFrete ?? 0) > 0));
    const menos = comFrete
      ? (tC as number) - (tA as number)
      : (colado?.preco ?? melhorMesmo.preco) - alternativa.preco;
    resumo =
      `Mais em conta: ${moeda(alternativa.preco)}, ${moeda(menos)} a menos ${comFrete ? "no custo final, já com o frete," : "no produto"} que o anúncio que você colou` +
      `${alternativa.freteGratis === true ? ", com frete grátis" : ""}` +
      `${alternativa.lojaOficial ? ", loja oficial da marca" : ""}. ` +
      `Não é idêntico: ${alternativa.muda ?? "muda um detalhe"}. ` +
      `Se fizer questão de exatamente o que você colou, o melhor é ${frasesDoMesmo(melhorMesmo)}.`;
  } else {
    const tEscolhaTotal = totalDaOpcao(escolha);
    const tColadoTotal = colado ? totalDaOpcao(colado) : null;
    const menosNoTotal = tEscolhaTotal != null && tColadoTotal != null;
    const tEscolha = tEscolhaTotal ?? escolha.preco;
    const tColado = tColadoTotal ?? colado?.preco ?? null;
    const menos = tColado != null && escolha !== colado ? tColado - tEscolha : 0;
    const comFrete = escolha.freteGratis === false && tEscolhaTotal != null;
    resumo =
      [
        escolha.tipo === "colado"
          ? "O anúncio que você colou já é o melhor preço do mesmo produto"
          : `Mesmo produto por ${moeda(escolha.preco)}${menos >= 0.5 ? `, ${moeda(menos)} a menos${comFrete ? " já com o frete" : menosNoTotal ? "" : " no produto"}` : ""}`,
        escolha.freteGratis === true ? "com frete grátis" : null,
        comFrete
          ? `frete de ${moeda(escolha.custoFrete as number)} para o seu CEP à parte (total ${moeda(tEscolha)})`
          : null,
        escolha.lojaOficial ? "vendido pela loja oficial da marca" : null,
      ]
        .filter(Boolean)
        .join(", ") + ".";
  }
  return { escolha, resumo, pontos: [], calculada: true };
}

function resumoDaOpcao(
  o: Opcao,
  colado: Opcao | null,
  foto: number | null,
  decisao?: ReturnType<typeof decisaoDaTela>,
) {
  const d = o.detalhes;
  const pr = o.precos;
  const pix = pr ? num(pr["pix"]) : null;
  const cheio = pr ? num(pr["cheio"]) : null;
  const parc = (pr?.["parcelas"] as Bruto | null) ?? null;
  const cb = colado && o !== colado ? custoBeneficio(colado, o) : null;
  return {
    foto,
    preco_no_pix: pix,
    preco_cheio_cartao: cheio,
    parcelado: parc
      ? `${num(parc["vezes"])}x de ${num(parc["valor"])}${parc["semJuros"] === true ? " sem juros" : " com juros"}`
      : null,
    custo_por_unidade: cb
      ? `${cb.unitOutro.toFixed(2)} ${rotuloDaUnidade(cb.tipo)} (colado: ${cb.unitColado.toFixed(2)})`
      : null,
    n: o.n,
    tipo:
      o.tipo === "colado"
        ? "anuncio colado pelo cliente"
        : o.tipo === "mesmo"
          ? "MESMO produto em outra loja (conferido pela foto)"
          : "PARECIDO, nao e o mesmo produto",
    papel_na_tela:
      decisao?.alternativa === o
        ? "MELHOR ALTERNATIVA (mais barata, muito parecida; destaque na tela)"
        : decisao?.melhorMesmo === o
          ? "MELHOR PRECO DO MESMO PRODUTO"
          : null,
    titulo: o.titulo,
    loja: o.loja,
    preco: o.preco,
    frete:
      o.freteGratis === true
        ? "gratis"
        : o.freteGratis === false
          ? totalDaOpcao(o) != null
            ? `pago, ${o.custoFrete} para o CEP do cliente (total com frete ${totalDaOpcao(o)})`
            : "pago, valor nao informado"
          : "nao informado",
    loja_oficial_da_marca: o.lojaOficial,
    avaliacao_das_pessoas: o.avaliacoes
      ? `${o.avaliacoes.nota} de 5 (${o.avaliacoes.total} avaliacoes)`
      : "nao informada",
    o_que_muda: o.muda,
    vantagem: o.vantagem,
    desvantagens: o.desvantagens ?? null,
    qualidade_x_colado: o.qualidade ?? null,
    semelhanca: o.semelhanca,
    caracteristicas: (d?.caracteristicas ?? []).slice(0, 12).map((c) => `${c.nome}: ${c.valor}`),
    destaques: (d?.destaques ?? []).slice(0, 4),
    descricao: d?.descricao ? d.descricao.slice(0, 350) : null,
  };
}

type Resposta = {
  escolha?: number;
  resumo?: string;
  pontos?: { n?: number; a_favor?: string; contra?: string }[];
};

/** Pede a análise; qualquer falha devolve a escolha calculada. */
export async function ajudarAEscolher(
  opcoes: Opcao[],
  precos: number[] | null = null,
): Promise<Ajuda | null> {
  const calculada = escolhaCalculada(opcoes, precos);
  if (opcoes.length < 2) return calculada;
  const colado = opcoes.find((o) => o.tipo === "colado") ?? null;
  const decisao = decisaoDaTela(opcoes, null, precos);
  /* FOTOS (Weslei, 28/09: "veja a foto, descrição, detalhes,
     características, preço"): até 7, o colado primeiro; a foto N do pedido é
     a opção de "foto": N. */
  const comFoto = opcoes.filter((o) => o.imagem).slice(0, 7);
  const fotoDe = new Map(comFoto.map((o, i) => [o.n, i + 1] as const));
  const prompt = `Voce e um consultor de compras honesto e criterioso. Um cliente colou o link de um produto e o comparador achou as opcoes abaixo (JSON, com FOTOS anexadas na ordem do campo "foto"). Objetivo do cliente: o produto MAIS PROXIMO possivel do que ele colou, pelo melhor custo-beneficio.
Analise, para cada opcao: a foto (modelo, cor, pecas, acessorios, estado), a descricao, as caracteristicas, o preco (no Pix e parcelado quando houver), o frete (pago pesa contra; "nao informado" nao pesa), a loja oficial da marca, a avaliacao das pessoas (nota e quantidade; poucas avaliacoes valem pouco; "nao informada" nao pesa) e o que muda em relacao ao anuncio colado.
Regras:
- Use SO o que esta nos dados e nas fotos. Nunca invente caracteristica, garantia, prazo ou beneficio. Na duvida, diga que nao da para confirmar.
- "MESMO produto" e o mesmo item do anuncio colado. "PARECIDO" NAO e o mesmo produto: so escolha um parecido se ele for quase igual ao colado (a foto e as caracteristicas confirmam) e sair mais barato, ou tiver vantagem real; diga o que muda.
- Pense como um comprador cuidadoso: olhe tudo (fotos, caracteristicas, descricao, loja, frete, pagamento), nao so o preco nem so a foto. Cite as desvantagens de cada opcao quando houver (campo desvantagens e o que as caracteristicas mostram); nunca invente.
- Quantidade diferente: compare o custo_por_unidade. Mais barato no total mas mais caro por unidade nao e vantagem; mais caro no total e mais barato por unidade pode ser, se o cliente precisar da quantidade (diga isso).
- Compare o preco no Pix com o preco no Pix e o parcelado com o parcelado.
- A tela ja destaca a opcao marcada em papel_na_tela. A escolha e a MELHOR ALTERNATIVA quando ela existe; senao, o MELHOR PRECO DO MESMO PRODUTO. Nos pontos, diga com clareza o que muda e quanto se economiza, e cite a opcao do mesmo produto para quem faz questao de exatamente o que colou.
- Seja especialista na categoria do produto: diga o que realmente importa nela (ex.: voltagem, capacidade, cor/acabamento, modelo, compatibilidade), sem especular.
- Portugues do Brasil, frases curtas, sem exagero, sem caixa alta, sem citar inteligencia artificial.
Responda SO com JSON: {"escolha": n da opcao, "resumo": "ate 240 caracteres explicando por que e a melhor escolha", "pontos": [{"n": n, "a_favor": "ate 90 caracteres", "contra": "ate 90 caracteres ou vazio"}]} com ate 4 pontos (inclua a escolhida e o anuncio colado).
Opcoes: ${JSON.stringify(opcoes.map((o) => resumoDaOpcao(o, colado, fotoDe.get(o.n) ?? null, decisao)))}`;
  /* Cheaper Inference primeiro (09/10), GPT de reserva (chaves próprias,
     não gastam a cota gratuita da Gemini que a conferência pela foto usa);
     sem os dois, a fila Gemini/Gemma, com as fotos. */
  let texto: string | null = null;
  const gpt = await perguntarAoLlm(
    prompt,
    20_000,
    comFoto.map((o) => o.imagem as string),
  );
  if (gpt.ok) texto = gpt.texto;
  else {
    const fotos = (await Promise.all(comFoto.map((o) => baixarFoto(o.imagem)))).filter(
      (f): f is NonNullable<typeof f> => f != null,
    );
    const partes =
      fotos.length === comFoto.length ? [{ text: prompt }, ...fotos] : [{ text: prompt }];
    const r = await gerarComModelos(partes, { prazo: 20_000, rota: "ajudar-escolher" });
    if (r.ok) texto = r.texto;
  }
  if (!texto) return calculada;
  const j = lerJson<Resposta>(texto);
  const resumoModelo = txt(j?.resumo);
  /* COERENCIA (02/10): a escolha e sempre a da tela (alternativa ou melhor
     preco do mesmo produto). O modelo contribui com os pontos; o resumo dele
     so vale quando escolheu a mesma opcao. */
  if (!calculada) return null;
  const escolha = calculada.escolha;
  const resumo = j?.escolha === escolha.n && resumoModelo ? resumoModelo : calculada.resumo;
  const pontos = (j?.pontos ?? [])
    .map((p) => {
      const o = opcoes.find((x) => x.n === p.n);
      return o
        ? {
            n: o.n,
            titulo: o.titulo,
            loja: o.loja,
            preco: o.preco,
            aFavor: (txt(p.a_favor) ?? "").slice(0, 140),
            contra: (txt(p.contra) ?? "").slice(0, 140),
          }
        : null;
    })
    .filter((p): p is NonNullable<typeof p> => p != null && (p.aFavor !== "" || p.contra !== ""))
    .slice(0, 4);
  return { escolha, resumo: resumo.slice(0, 320), pontos, calculada: false };
}
