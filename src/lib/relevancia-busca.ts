/* RÉGUA DE RELEVÂNCIA (09/12, "anti mofo" devolveu copo térmico):
   a busca do Mercado Livre casa o pedido com o PRODUTO — "anti mofo"
   devolve desumidificador e tinta anti-mofo, nunca copo térmico — e a
   nossa devolvia o copo porque casava só o token "anti" (de
   "anti-vazamento"): o tipo era a primeira palavra significativa e
   nenhuma perna exigia os outros termos. A régua aqui é a mesma em
   todas as pernas: TODOS os termos significativos da consulta têm de
   aparecer no título (semântica E, não OU), com tolerância a
   singular/plural, ordem livre e sinônimos óbvios do próprio catálogo.
   Número exige igualdade exata (13 não é 128, 5 não é 55). Nada casa →
   vazio com sugestões, nunca lista de enchimento (o ML preenche com 50
   genéricos quando não acha nada; esse comportamento NÃO é copiado).
   Puro, sem rede: vale no servidor (antes de ler a oferta) e nos testes. */

import { NOS } from "@/content/taxonomia";
import { sinonimosDoTipo } from "@/lib/busca-intencao";
import { PALAVRAS_VAZIAS } from "@/lib/termo-busca";

/** Normalizar para comparar: sem acento, minúsculo, hífen vira espaço
    ("anti-mofo" casa com "anti mofo"; "5ª" vira "5"). */
export const normalizarConsulta = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[ªº]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Palavras que não identificam o produto: intenção genérica ("presente",
    "comprar", "melhor"), o destinatário ("para mãe") e o dia/ocasião —
    não o que se procura. "pro" NÃO entra aqui: é modelo ("iphone 17 pro"). */
const GENERICOS = new Set([
  "presente",
  "presentes",
  "ideia",
  "ideias",
  "sugestao",
  "sugestoes",
  "dica",
  "dicas",
  "comprar",
  "quero",
  "procura",
  "procurando",
  "acha",
  "achar",
  "tem",
  "melhor",
  "melhores",
  "barato",
  "barata",
  "baratos",
  "baratas",
  "oferta",
  "ofertas",
  "promocao",
  "promocoes",
  "conta",
  "dia",
  "dias",
  /* Classe genérica ("máquina lava e seca" é "lava e seca"; "máquina de
     café" é "cafeteira"): nunca distingue o produto, o tipo já cuida. */
  "maquina",
  "aparelho",
  "equipamento",
  "produto",
  "modelo",
  "item",
  "versao",
  "tipo",
  /* Verbos de intenção ("para usar", "para sala de estar"): não são o
     produto. */
  "uso",
  "usar",
  "estar",
  "mae",
  "pai",
  "filho",
  "filha",
  "marido",
  "esposa",
  "namorado",
  "namorada",
  "amigo",
  "amiga",
  "avo",
  "tia",
  "tio",
  "irmao",
  "irma",
]);

/** Siglas de 2 letras que são o produto (mesmo conjunto de termo-busca). */
const SIGLAS = new Set(["tv", "ar", "pc"]);

/** Sinônimos curtos que o próprio catálogo usa (4K é UHD no anúncio;
    "para homem" é "masculino" no título). */
const SINONIMOS_CURTOS: Record<string, string[]> = {
  "4k": ["4k", "uhd"],
  uhd: ["uhd", "4k"],
  cafe: ["cafe", "cafeteira"],
  cafeteira: ["cafeteira", "cafe"],
  homem: ["homem", "masculino"],
  masculino: ["masculino", "homem"],
  mulher: ["mulher", "feminino"],
  feminino: ["feminino", "mulher"],
  menino: ["menino", "infantil"],
  menina: ["menina", "infantil"],
  bebe: ["bebe", "infantil"],
  crianca: ["crianca", "infantil"],
};

/** Ponte de conceito para sugestão (não para o portão): a palavra do
    problema ("mofo") e a categoria que o resolve ("Desumidificadores",
    nó real da taxonomia). O portão continua exigindo o termo no título;
    a ponte só sugere para onde ir quando nada casa. */
const CONCEITOS: Record<string, string> = {
  mofo: "Desumidificadores",
  antimofo: "Desumidificadores",
};

const ehNumero = (p: string) => /^\d+$/.test(p);

/** Termos significativos da consulta: o que identifica o produto.
    Sem termo significativo (só "presente", só "de"), a régua não bloqueia
    nada e valem os escudos existentes. */
export function termosSignificativos(consulta: string): string[] {
  const palavras = normalizarConsulta(consulta).split(" ").filter(Boolean);
  return palavras
    .filter((p, k) => {
      /* Cômodo depois de "para" é contexto, não produto ("tomada para
         banheiro" é tomada elétrica; "cozinha compacta" mantém "cozinha",
         porque ali ela é o produto). */
      if (COMODOS.has(p) && (palavras[k - 1] === "para" || palavras[k - 1] === "pra"))
        return false;
      return true;
    })
    .filter(
      (p) =>
        !PALAVRAS_VAZIAS.has(p) &&
        !GENERICOS.has(p) &&
        (ehNumero(p) || p.length >= 3 || SIGLAS.has(p)),
    );
}

/** Cômodos: contexto de uso depois de "para", nunca o produto. */
const COMODOS = new Set([
  "banheiro",
  "cozinha",
  "quarto",
  "sala",
  "lavanderia",
  "varanda",
  "escritorio",
  "jardim",
  "piscina",
  "garagem",
  "corredor",
  "closet",
  "despensa",
  "area",
  "servico",
]);

/** Singular de uma palavra ("ventiladores" → "ventilador", "móveis" →
    "móvel", "corações" → "coração"). Só vale para comparar: "pires"
    vira "pir", o que não casa com nada e não faz mal. */
export const singularDe = (p: string): string =>
  p
    .replace(/(oes|aes)$/, "ao")
    .replace(/eis$/, "el")
    .replace(/(es|s)$/, "");

/** Plural ("ventilador" → "ventiladores", "coração" → "corações"). */
export const pluralDe = (p: string): string => {
  if (/(oes|aes|s)$/.test(p)) return p;
  if (/ao$/.test(p)) return p.replace(/ao$/, "oes");
  if (/el$/.test(p)) return p.replace(/el$/, "eis");
  if (/[rlzn]$/.test(p)) return `${p}es`;
  return `${p}s`;
};

/** Mesma palavra, ignorando singular/plural ("ventilador" = "ventiladores"). */
export const mesmaPalavra = (a: string, b: string): boolean =>
  a === b || singularDe(a) === singularDe(b);

/** Um número casa com a palavra quando é o número exato ("13" não é "128",
    "5" não é "55"): igual, ou seguido só de unidade ("11kg", "55pol"). */
const numeroCasa = (termo: string, palavra: string): boolean =>
  palavra === termo ||
  (palavra.startsWith(termo) && /^[a-z]+$/.test(palavra.slice(termo.length)));

/** Tensão ("220v") casa com o número nu ("220") e com bivolt. */
const tensaoCasa = (termo: string, palavra: string): boolean => {
  const m = /^(\d+)v$/.exec(termo);
  return m ? palavra === termo || palavra === m[1]! || palavra === "bivolt" : false;
};

/** Um termo casa com uma palavra do título: igual, singular/plural,
    diminutivo ("capinha" é "capa"), prefixo curto ("natal" em
    "natalina", "lava" em "lavadora"), composto ("mofo" em "antimofo")
    ou sinônimo do catálogo ("geladeira" em "refrigerador"). */
export function termoCasaComPalavra(termo: string, palavra: string): boolean {
  if (ehNumero(termo)) return numeroCasa(termo, palavra);
  if (mesmaPalavra(termo, palavra)) return true;
  if (tensaoCasa(termo, palavra)) return true;
  if (diminutivoCasa(termo, palavra)) return true;
  if (termo.length >= 4 && palavra.length >= 4) {
    const diff = palavra.length - termo.length;
    if (palavra.startsWith(termo) && diff >= 0 && diff <= 4) return true;
    if (termo.startsWith(palavra) && -diff >= 0 && -diff <= 3) return true;
    if (palavra.endsWith(termo) && diff >= 0 && diff <= 5) return true;
  }
  const sinonimos = SINONIMOS_CURTOS[termo] ?? sinonimosDoTipo(termo);
  if (sinonimos?.some((s) => mesmaPalavra(s, palavra) || mesmaRaizGenero(s, palavra)))
    return true;
  const grupoDaPalavra = sinonimosDoTipo(palavra);
  if (grupoDaPalavra?.some((s) => mesmaPalavra(s, termo) || mesmaRaizGenero(s, termo)))
    return true;
  return false;
}

/** Diminutivo ("capinha" → "cap" + "capa", "mesinha" → "mesa"): tira o
    sufixo e casa com o radical. "farinha" vira "far", mas só casa com
    palavra que comece por "far" e tenha no máximo 2 letras a mais. */
const diminutivoCasa = (termo: string, palavra: string): boolean => {
  const radical = (p: string) =>
    p.replace(/(zinho|zinha)$/, "").replace(/(inho|inha)$/, "").replace(/(ito|ita)$/, "");
  const t = radical(termo);
  const p = radical(palavra);
  if (t !== termo && t.length >= 3 && palavra.startsWith(t) && palavra.length - t.length <= 2)
    return true;
  if (p !== palavra && p.length >= 3 && termo.startsWith(p) && termo.length - p.length <= 2)
    return true;
  return false;
};

/** Mesmo radical com -o/-a ("masculino" = "masculina"): só vale dentro
    dos sinônimos, nunca como regra geral ("copo" não vira "copa"). */
const mesmaRaizGenero = (a: string, b: string): boolean =>
  a.length >= 4 &&
  b.length >= 4 &&
  /[oa]$/.test(a) &&
  /[oa]$/.test(b) &&
  a.slice(0, -1) === b.slice(0, -1);

/** Todos os termos significativos da consulta aparecem no título
    (ordem livre). Sem termo significativo, não bloqueia. */
export function casaComAConsulta(nome: string | null | undefined, consulta: string): boolean {
  const termos = termosSignificativos(consulta);
  if (termos.length === 0) return true;
  const palavras = normalizarConsulta(nome ?? "")
    .split(" ")
    .filter(Boolean);
  return termos.every((t) => palavras.some((p) => termoCasaComPalavra(t, p)));
}

/** Algum termo significativo aparece no título (OU, não E): só para a
    perna de mais vendidos da categoria, que completa a página com a
    categoria prevista quando o catálogo não tem nada ("guirlanda natal"
    aceita "Pisca Pisca 100 Leds Natal", que é da mesma categoria e cita
    "natal"; sem nenhum termo, nem ela entra). */
export function algumTermoCasa(nome: string | null | undefined, consulta: string): boolean {
  const termos = termosSignificativos(consulta);
  if (termos.length === 0) return true;
  const palavras = normalizarConsulta(nome ?? "")
    .split(" ")
    .filter(Boolean);
  return termos.some((t) => palavras.some((p) => termoCasaComPalavra(t, p)));
}

/** Sugestões quando nada casa ("você quis dizer", termos próximos):
    o plural/singular da consulta de 1 termo e os nomes da taxonomia que
    compartilham um termo com a consulta ("ventilador" → "Ventiladores").
    Nunca inventa termo: só o que existe no catálogo ou na taxonomia. */
export function sugerirTermos(consulta: string, maximo = 4): string[] {
  const termos = termosSignificativos(consulta);
  if (termos.length === 0) return [];
  const consultaNormal = normalizarConsulta(consulta);
  const achadas: string[] = [];
  const incluir = (s: string) => {
    const n = normalizarConsulta(s);
    if (n && n !== consultaNormal && !achadas.some((a) => normalizarConsulta(a) === n))
      achadas.push(s);
  };
  /* O plural só é sugerido quando existe no catálogo (um nó da
     taxonomia com a mesma palavra): "ventilador" → "ventiladores";
     termo sem sentido ("zxqvkjwplm") não ganha variante inventada. */
  if (termos.length === 1) {
    const variante = pluralDe(termos[0]!);
    const existe = Object.values(NOS).some((no) =>
      normalizarConsulta(no.nome)
        .split(" ")
        .some((p) => mesmaPalavra(variante, p)),
    );
    if (existe) incluir(variante);
  }
  for (const t of termos) {
    const conceito = CONCEITOS[t];
    if (conceito) incluir(conceito);
  }
  for (const no of Object.values(NOS)) {
    if (achadas.length >= maximo) break;
    const palavrasNo = normalizarConsulta(no.nome).split(" ").filter(Boolean);
    if (
      termos.some((t) =>
        palavrasNo.some((p) => termoCasaComPalavra(t, p) || termoCasaComPalavra(p, t)),
      )
    )
      incluir(no.nome);
  }
  return achadas.slice(0, maximo);
}
