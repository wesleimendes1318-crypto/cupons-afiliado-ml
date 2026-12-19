/* Conferencia do MESMO produto pela Gemini, com a chave do servidor
   (GEMINI_API_KEY nos secrets). A extensao chama isto quando a chave dela
   falha ou nao existe: a comparacao nao pode depender de uma configuracao no
   computador de casa.

   Como confere: a Gemini primeiro descreve a FOTO do anuncio original (tipo,
   cor, bordas, material, formato, detalhes visiveis) e depois compara cada
   candidato com essa descricao, pela foto e pelo titulo. So passa o que ela
   disser que e igual com confianca alta. Candidato sem foto nao passa: sem
   imagem nao da para garantir (caso real: capinha com borda preta x capinha
   toda transparente). A foto sozinha nao decide mais (09/12, N1): o titulo
   e os atributos confirmam (segundo sinal) e a confianca minima e 90, com
   a faixa 80-89 em quarentena (vira parecido, nunca recomendado). */

import { diferencaDeModelo, travaDeComparacao } from "@/lib/modelo-titulo";
import {
  NOME_RESERVA_GROQ,
  tentarReservaGroq,
  type ParteVisao,
} from "@/lib/fila-nuvem";
import { registrarUso, temCota, type RotaOrcamento } from "@/lib/orcamento-llm";
import {
  chaveCacheEmbedding,
  compararFotosPorEmbedding,
  provedorEmbeddingsPadrao,
} from "@/lib/visao-embeddings";
import { voltagemDoTexto } from "@/lib/voltagem";

export type Anuncio = {
  titulo?: string | null | undefined;
  categoria?: string | null | undefined;
  fatos?: string | null | undefined;
  imagem?: string | null | undefined;
  preco?: number | null | undefined;
  /* Foto é miniatura do Google (fonte SerpAPI, 10/12): só para
     candidatos com esta marca o portão aceita os hosts de miniatura do
     Google; as outras fontes continuam só com os hosts das lojas. */
  fotoGoogle?: boolean | null | undefined;
};

type Parte = ParteVisao;

type Resultado =
  | { ok: true; texto: string; modelo: string }
  | { ok: false; status: number; erro: string; modelo?: string };

/* 2.5 Flash sem a etapa de "pensar" responde em segundos; o prazo e curto. */
/* Cada modelo tem a sua cota gratuita (medido em 25/09: 2.5-flash e
   flash-latest em 429 o resto do dia depois das baterias). O 2.5-flash-lite
   entra como mais uma cota; modelo que a chave nao tem (404) e pulado. */
/* gemini-2.5-flash-lite saiu (27/09: 404 "no longer available to new
   users") e so gastava a vaga do segundo modelo. */
const MODELOS = ["gemini-flash-lite-latest", "gemini-2.5-flash", "gemini-flash-latest"];
/* CONFIANCA MINIMA 90 (regra aprovada pelo Weslei em 25/09,
   docs/regras/comparacao.md: "sempre com confianca minima de 90"). A faixa
   80-89 e QUARENTENA: o candidato vira parecido e nunca e recomendado como
   melhor escolha (ver `vereditoFinal`). */
export const CONFIANCA_MINIMA = 90;
export const CONFIANCA_QUARENTENA = 80;

/* ROUPA E FOTO IGUAL (Weslei, 27/09): o agasalho "Basic 3s" colado e o
   "Woven 3 Listras" da loja oficial tinham a MESMA foto oficial (mesma pessoa,
   mesma pose), mas a conferencia reprovou so pelo nome no titulo, e a loja
   R$ 83 mais barata foi para "Parecidos". Contradicao e o que os DOIS dizem de
   forma diferente; nome de linha ou abreviacao que so um titulo tem nao conta.
   A IA tambem diz se e a mesma foto (mesma_foto) e o quanto parece
   (semelhanca), para revisar e para ordenar as alternativas. */
export const REGRA_NOMES =
  "Contradicao so existe quando os DOIS anuncios dizem coisas diferentes sobre o mesmo ponto. Palavra que so um " +
  "dos titulos tem (nome de linha, apelido, abreviacao, basic, essentials, tipo de tecido) NAO e contradicao quando " +
  "a foto e o resto batem; abreviacoes equivalem (3s = 3 Stripes = 3 Listras; WV = Woven). Tecidos: malha = " +
  "tricot = knit = moletom leve; woven = tecido plano = tactel = microfibra; malha x woven e diferenca.\n" +
  "Roupa, calcado e acessorio de moda: compare as pecas (conjunto jaqueta + calca x so jaqueta), a cor de cada " +
  "parte, listras ou estampa e onde ficam, logo, gola, capuz, ziper, bolsos, modelagem e genero; tecido so conta " +
  "quando os dois informam e sao diferentes (tricot x woven). Tamanho da grade (P, M, G, 40, 42) NAO e diferenca: " +
  "cada anuncio vende varios tamanhos.\n" +
  "mesma_foto=true quando a foto do candidato e a MESMA foto do original ou da mesma sessao de fotos (mesma pessoa " +
  "ou manequim, mesma pose, mesmo produto), mesmo recortada, com outro fundo ou outro enquadramento. Com " +
  "mesma_foto=true e nada na foto contradizendo, so contradicao EXPLICITA nos dois titulos derruba o igual.\n" +
  "semelhanca de 0 a 100: quanto o produto do candidato se parece com o do original (100 = identico).\n";
/* O que muda e o que NAO muda o produto, por categoria do marketplace
   (Weslei, 27/09: "considere todas as categorias"). */
export const REGRA_CATEGORIAS =
  "NUNCA sao diferenca (nao mudam o produto): loja, frete, prazo, garantia da loja, forma de pagamento, palavras de venda " +
  "(original como propaganda, lancamento, envio imediato, promocao, nota fiscal), ordem das palavras, sinonimos, portugues x ingles, " +
  "codigo do vendedor, embalagem nova do mesmo produto, lote ou validade, foto de caixa x foto do produto, marca dagua, " +
  "e variacao a escolha no anuncio (cor, tamanho, voltagem) quando inclui a do original.\n" +
  "SEMPRE sao diferenca, em qualquer categoria: condicao (novo x usado, seminovo, recondicionado, vitrine, mostruario, " +
  "avariado, sem caixa, tester), original x replica, similar, compativel ou generico, outra marca, e kit x unidade, par " +
  "ou quantidade diferente.\n" +
  "SEMPRE e diferenca, mesmo com foto identica: produto completo (aparelho, eletrodomestico, equipamento) x so " +
  "uma PARTE dele (carcaca, frontal, tampa, gabinete, moldura, display/tela, refil, peca de reposicao, acessorio " +
  "avulso). Peca custa muito menos e o vendedor usa a foto do aparelho: confira se o titulo diz que e so a peca.\n" +
  "OUTRO TIPO OU OUTRO USO NUNCA e igual nem parecido (igual=false, parecido=false), mesmo com palavras em comum no " +
  "titulo: bebedouro/fonte para pet x fonte decorativa de sala ou jardim, capa x aparelho, brinquedo x decoracao.\n" +
  "O que decide em cada categoria (conta so se os dois informam e diferem):\n" +
  "Celulares e informatica: modelo e geracao, armazenamento, RAM, cor, 4G x 5G, chip, teclado ABNT2 x US, polegadas.\n" +
  "Eletrodomesticos, eletronicos, ferramentas, agro e industria: voltagem (110/127, 220, bivolt), potencia, capacidade em " +
  "litros ou kg, com ou sem bateria/carregador, acessorios inclusos, monofasico x trifasico, cor/acabamento (inox x branco).\n" +
  "Acessorios para veiculos e pecas: veiculo, ano e motor compativeis, lado (esquerdo x direito), dianteiro x traseiro, " +
  "medida (aro, pneu 175/70 R14, indices de carga e velocidade), par x unidade.\n" +
  "Beleza, perfumaria e cuidado pessoal: volume ou peso, concentracao (parfum, EDP, EDT, colonia), tom ou cor da " +
  "maquiagem, refil x com frasco, itens do kit.\n" +
  "Alimentos, bebidas, suplementos e saude: sabor, peso ou volume, quantidade de unidades, versao (zero, sem lactose, " +
  "integral), dosagem ou concentracao.\n" +
  "Pet: faixa de peso ou porte do animal, idade (filhote x adulto), sabor, quantidade (pipetas, comprimidos).\n" +
  "Bebes: tamanho e quantidade de fraldas, faixa de idade ou peso.\n" +
  "Calcados, bolsas e joias: modelo, cor, material (ouro 18k x folheado, couro x sintetico); numeracao da grade nao conta; " +
  "tamanho da bolsa ou aro do anel informado no titulo conta.\n" +
  "Casa, moveis, decoracao, colchoes e construcao: medidas, tamanho (solteiro, casal, queen, king), cor e acabamento, " +
  "material, quantidade de pecas, densidade, bitola, comprimento.\n" +
  "Esportes, brinquedos, festas e papelaria: peso (halter), tamanho, cor, numero de pecas, tema ou personagem, gramatura, " +
  "quantidade.\n" +
  "Games, livros, musica e filmes: plataforma (PS5 x PS4), midia fisica x digital, edicao (padrao, deluxe, capa dura x " +
  "brochura), idioma, volume, formato (CD, vinil, Blu-ray); reimpressao nao conta.\n" +
  "Cameras e instrumentos: so corpo x kit com lente, modelo, canhoto x destro, numero de cordas.\n" +
  "Item unico (veiculo, imovel, ingresso, servico, usado unico, antiguidade): so e igual se for o mesmo item.\n";
/* Categoria e ficha do original no texto da conferencia (27/09): a IA aplica
   a regra da categoria e compara com os fatos do anuncio, nao so o titulo. */
function fatosDoOriginal(original: Anuncio): string {
  return (
    (original.categoria ? "\nCategoria: " + original.categoria.slice(0, 300) : "") +
    (original.fatos ? "\nFicha do anuncio original: " + original.fatos.slice(0, 900) : "")
  );
}

/* Peca no lugar do aparelho (pedido 535, 30/09): mesma regra da extensao
   (extensao/comparador.js). Original que nao e peca x candidato carcaca,
   tampa, moldura, frontal, display/tela avulsa, refil ou peca de reposicao. */
export const RE_PECA_PARTE =
  /^\s*(?:\d+\s*(?:un\w*\s*)?|kit\s+)?(carca[çc]as?|gabinetes?|molduras?|tampas?|painel frontal|frontal (?:de|do|da|para)|telas? touch|touch ?screen|display (?:de|do|da|para|lcd|oled|compat[ií]vel)|refil|refis|pe[çc]as? de reposi[çc][ãa]o|(?:somente|apenas|s[oó]) (?:a )?pe[çc]a|suporte (?:de|para))\b/i;
export const MUDA_PECA = "Apenas carcaça / peça de reposição (não é o aparelho completo)";
export function pecaNoLugarDoAparelho(
  original: string | null | undefined,
  candidato: string | null | undefined,
) {
  return !RE_PECA_PARTE.test(String(original ?? "")) && RE_PECA_PARTE.test(String(candidato ?? ""));
}

/* ESPECULACAO NAO E DIFERENCA (02/10, pedido 550: "o candidato nao informa
   e o '4' do titulo pode indicar outra capacidade" tirou da tabela a mesma
   geladeira Black Inox da loja oficial Brastemp, com a mesma foto).
   Contradicao e o que os DOIS anuncios dizem de forma diferente. */
export const RE_ESPECULACAO =
  /\b(n[aã]o (informa|especifica|menciona|cita|confirma|indica)|sem informa[çc][aã]o|pode (indicar|ser|significar|sugerir)|possivelmente|provavelmente|talvez|n[aã]o (é|e) poss[ií]vel (confirmar|saber|verificar|afirmar))\b/i;
export function soEspeculacao(d: string | null | undefined) {
  return RE_ESPECULACAO.test(String(d ?? ""));
}

/* CONDICAO pelo titulo (27/09): usado, recondicionado, vitrine... nunca e o
   mesmo produto que um novo, diga a IA o que disser. */
const RE_CONDICAO =
  /\b(usad[oa]s?|seminov[oa]s?|semi-nov[oa]s?|recondicionad[oa]s?|vitrine|mostru[aá]rio|open ?box|avariad[oa]s?|sem caixa|tester|refurbished|used)\b/i;
export function condicaoDoTitulo(t: string | null | undefined): string | null {
  const m = RE_CONDICAO.exec(String(t ?? ""));
  return m ? (m[1] ?? "").toLowerCase() : null;
}

/* Revisao de quem teve a MESMA foto mas foi reprovado: so vira igual com a
   segunda conferencia (de preferencia outro modelo) dizendo igual, sem
   diferenca, tambem com mesma_foto e com confianca >= 90. */
const CONFIANCA_REVISAO = 90;
const MAX_REVISAO = 4;
/* Vereditos guardados antes desta regra (27/09) nao valem: podem ser
   reprovacoes so por nome no titulo. */
const REGRAS_DESDE = Date.parse("2026-09-28T00:00:00Z");

/* GEMMA (autorizado pelo Weslei em 25/09): so quando a Gemini nao der
   (cota esgotada, fora do ar, tempo). Mesma chave, cota gratuita propria.
   Vem sempre DEPOIS de todos os Gemini; modelo que a chave nao tem (404) e
   pulado. Veredito do Gemma precisa de confianca maior (e mais fraco em
   detalhe de foto). */
/* gemma-3-27b-it saiu do ar (02/10, pedido 588: 404 "not found"). */
/* 26b-a4b primeiro (05/10, diagnostico): o 31b da erro 500 com foto. */
const MODELOS_GEMMA = ["gemma-4-26b-a4b-it", "gemma-4-31b-it"];
const CONFIANCA_MINIMA_GEMMA = 90;
const ehGemma = (modelo: string | undefined) => /^gemma/i.test(modelo ?? "");
const confiancaMinima = (modelo: string | undefined) =>
  ehGemma(modelo) ? CONFIANCA_MINIMA_GEMMA : CONFIANCA_MINIMA;

/* COTA DO DIA (28/09): 2.5-flash e flash-latest tem 20 pedidos por dia na
   cota gratuita. Depois do 429 de cota DIARIA, o modelo sai da fila ate a
   cota voltar (meia-noite do Pacifico = 07:00 UTC, com folga), em vez de
   gastar o tempo da segunda conferencia a cada consulta. Vale enquanto o
   servidor estiver de pe (memoria). */
const cotaAcabou = new Map<string, number>();
function proximaVoltaDaCota(): number {
  const d = new Date();
  const volta = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8, 0, 0);
  return volta > Date.now() ? volta : volta + 86_400_000;
}
/* A cota esgotada fica tambem no banco (ia_cotas), para todas as instancias
   do servidor; a leitura e guardada por 1 minuto. */
let cotasLidasEm = 0;
async function carregarCotas() {
  if (Date.now() - cotasLidasEm < 60_000) return;
  cotasLidasEm = Date.now();
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("ia_cotas" as never)
      .select("modelo,ate")
      .gt("ate" as never, new Date().toISOString() as never);
    for (const l of (data ?? []) as Array<{ modelo: string; ate: string }>)
      cotaAcabou.set(l.modelo, Date.parse(l.ate));
  } catch {
    /* sem banco: fica so a memoria */
  }
}
async function marcarCotaAcabou(modelo: string) {
  const ate = proximaVoltaDaCota();
  cotaAcabou.set(modelo, ate);
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin
      .from("ia_cotas" as never)
      .upsert({ modelo, ate: new Date(ate).toISOString() } as never);
  } catch {
    /* so memoria */
  }
}

function modeloDisponivel(m: string): boolean {
  const ate = cotaAcabou.get(m);
  if (!ate) return true;
  if (Date.now() >= ate) {
    cotaAcabou.delete(m);
    return true;
  }
  return false;
}

function ordemDosModelos(): string[] {
  const escolhido = (process.env["GEMINI_MODEL"] ?? "").trim();
  const gemini = escolhido ? [escolhido, ...MODELOS.filter((m) => m !== escolhido)] : MODELOS;
  const todos = [...gemini.filter((m) => !ehGemma(m)), ...MODELOS_GEMMA];
  const livres = todos.filter(modeloDisponivel);
  return livres.length ? livres : todos;
}

function paraBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...Array.from(bytes.subarray(i, i + 0x8000)));
  }
  return btoa(bin);
}

/* So foto de servidor de imagem conhecido: nada de baixar endereco
   qualquer que venha no pedido. Mercado Livre e, para a comparação com
   outros marketplaces (09/10), Amazon e Shopee; para o garimpo a partir de
   um link de outra loja (11/10), os servidores de imagem dessas lojas. */
export const RE_FOTO_PERMITIDA =
  /^https:\/\/([a-z0-9.-]*mlstatic\.com|m\.media-amazon\.com|images-na\.ssl-images-amazon\.com|[a-z0-9.-]*susercontent\.com|cf\.shopee\.com\.br|(a-static|i)\.mlcdn\.com\.br|images\d?\.kabum\.com\.br|imgs\.(casasbahia|pontofrio|extra)\.com\.br|[a-z0-9-]+\.b2w\.io|[a-z0-9-]+\.vtexassets\.com|[a-z0-9-]+\.vteximg\.com\.br|img\.ltwebstatic\.com|ae\d{2}\.alicdn\.com|ae-pic-a1\.aliexpress-media\.com|img\.kwcdn\.com|static\.netshoes\.com\.br|imgcentauro-a\.akamaihd\.net|static\.dafiti\.com\.br|cdn\.leroymerlin\.com\.br|images\.madeiramadeira\.com\.br|static\.petz\.com\.br|img\.drogasil\.com\.br|img\.drogaraia\.com\.br)\//i;

/* Miniatura do Google (10/12): só para candidatos da SerpAPI com
   fotoGoogle=true (ver `imagem`). Mesmo regex em
   src/lib/multiloja-resultado.ts (o que vai para a tela); manter os dois
   iguais. A confiança mínima continua 90: a miniatura pequena passa
   pelo mesmo VLM e pelo mesmo segundo sinal, sem afrouxar nada. */
export const RE_FOTO_GOOGLE =
  /^https:\/\/(encrypted-tbn\d\.gstatic\.com|lh\d\.googleusercontent\.com)\//i;

async function imagem(
  url: string | null | undefined,
  permitirGoogle = false,
): Promise<Parte | null> {
  if (!url || !(RE_FOTO_PERMITIDA.test(url) || (permitirGoogle && RE_FOTO_GOOGLE.test(url))))
    return null;
  /* JPEG em vez de WEBP (28/09): o Gemma nunca respondeu a conferencia (500
     com a foto webp). O mlstatic serve a mesma foto em .jpg; sem ela, usa a
     original. */
  const jpg = /\.webp$/i.test(url) ? url.replace(/\.webp$/i, ".jpg") : null;
  if (jpg) {
    const parte = await baixarImagem(jpg);
    if (parte) return parte;
  }
  return baixarImagem(url);
}

async function baixarImagem(url: string): Promise<Parte | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(6_000) });
    if (!r.ok) return null;
    const buf = await r.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > 1_500_000) return null;
    const tipo = (r.headers.get("content-type") ?? "image/jpeg").split(";")[0] ?? "image/jpeg";
    return {
      inline_data: {
        mime_type: /^image\//.test(tipo) ? tipo : "image/jpeg",
        data: paraBase64(buf),
      },
    };
  } catch {
    return null;
  }
}

/* Um modelo, uma chamada. */
async function chamarModelo(
  chave: string,
  modelo: string,
  partes: Parte[],
  sinal: AbortSignal,
): Promise<Resultado> {
  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-goog-api-key": chave },
        body: JSON.stringify({
          contents: [{ role: "user", parts: partes }],
          /* Gemma nao tem o modo JSON da Gemini: o pedido ja manda
             responder so JSON e lerJson tira o bloco {} do texto. */
          /* Raciocinio no minimo (05/10, diagnostico): 1,3 s em vez de 6,4 s
             com foto e sem tokens de pensamento. */
          generationConfig: ehGemma(modelo)
            ? { temperature: 0, thinkingConfig: { thinkingLevel: "minimal" } }
            : {
                responseMimeType: "application/json",
                temperature: 0,
                ...(/2\.5-flash/.test(modelo) ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
              },
        }),
        signal: sinal,
      },
    );
    const j = (await r.json().catch(() => null)) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      error?: {
        message?: string;
        details?: Array<{
          retryDelay?: string;
          violations?: Array<{ quotaId?: string; quotaValue?: string }>;
        }>;
      };
    } | null;
    if (r.ok) {
      const texto = (j?.candidates?.[0]?.content?.parts ?? [])
        .filter((p) => !p.thought && p.text)
        .map((p) => p.text)
        .join("");
      return texto
        ? { ok: true, texto, modelo }
        : { ok: false, status: 502, erro: "resposta vazia", modelo };
    }
    /* 429: qual cota acabou (por dia ou por minuto) e quando volta. */
    if (r.status === 429) {
      const det = j?.error?.details ?? [];
      const v = det.flatMap((d) => d.violations ?? [])[0];
      const volta = det.find((d) => d.retryDelay)?.retryDelay;
      const cota = v?.quotaId
        ? `cota ${v.quotaId}${v.quotaValue ? " limite " + v.quotaValue : ""}`
        : "cota esgotada";
      if (/PerDay/i.test(v?.quotaId ?? "")) void marcarCotaAcabou(modelo);
      return {
        ok: false,
        status: 429,
        erro: `${cota}${volta ? " volta em " + volta : ""}`,
        modelo,
      };
    }
    return { ok: false, status: r.status, erro: (j?.error?.message ?? "").slice(0, 160), modelo };
  } catch (e) {
    return {
      ok: false,
      status: 504,
      erro: String((e as Error)?.message ?? e).slice(0, 100),
      modelo,
    };
  }
}

/* Modelos em paralelo escalonado. Medido em 25/09 (1.98.1): o flash-lite
   passou dos 17 s em metade das consultas e, como os modelos eram tentados um
   depois do outro, nao sobrava tempo para o segundo. Agora o primeiro modelo
   sai na hora; se nao respondeu em 5 s (ou falhou), o proximo sai junto, e
   vale a primeira resposta boa. Cada modelo tem a sua cota gratuita. */
const ESCALONA_MS = 5_000;

async function gerar(
  partes: Parte[],
  opcoes: { ordem?: string[]; prazo?: number; iniciais?: number; rota?: RotaOrcamento } = {},
): Promise<Resultado> {
  /* FASE 3: sem cota da rota, nada de modelo: quem chamou cai para a
     resposta calculada. A checagem vem antes da chave para a falha ser
     429 (cota) e nao 503 (sem chave). */
  const rota = opcoes.rota ?? "conferir-foto";
  if (!(await temCota(rota)))
    return { ok: false, status: 429, erro: `cota do dia da rota ${rota} esgotada` };
  const ordem = opcoes.ordem ?? ordemDosModelos();
  const prazo = opcoes.prazo ?? 17_000;
  const inicio = Date.now();
  const chave = process.env["GEMINI_API_KEY"];
  if (!chave) {
    /* FASE 5: sem chave do Google, so a reserva Groq (se ligada, com
       GROQ_API_KEY nos Secrets) pode responder. Sem ela, o 503 de
       sempre e o comportamento atual continua identico. */
    const r = await tentarReservaGroq(partes, Math.min(9_000, prazo));
    if (r?.ok) {
      void registrarUso(rota);
      return r;
    }
    return { ok: false, status: 503, erro: "GEMINI_API_KEY ausente nos secrets" };
  }
  const ctrl = new AbortController();
  return new Promise<Resultado>((fim) => {
    let proximo = 0;
    let andando = 0;
    let acabou = false;
    const falhas: string[] = [];
    let escalona: ReturnType<typeof setTimeout> | null = null;
    const encerrar = (r: Resultado) => {
      if (acabou) return;
      acabou = true;
      clearTimeout(corte);
      if (escalona) clearTimeout(escalona);
      ctrl.abort();
      fim(r);
    };
    /* FASE 5 (fila de nuvem gratuita): Gemini, depois Gemma, depois a
       reserva Groq (`qwen/qwen3.8-27b`), so quando ligada (GROQ_API_KEY
       nos Secrets). A reserva tenta SO no tempo que resta do prazo: se
       o Google ja comeu o prazo inteiro, nao ha tempo e a falha volta
       como hoje. Sem chave da reserva, `tentarReservaGroq` devolve null
       e nada muda. A resposta da reserva conta no orcamento da rota,
       como qualquer chamada de modelo. */
    const encerrarComReserva = async (falha: {
      ok: false;
      status: number;
      erro: string;
      modelo: string;
    }): Promise<void> => {
      clearTimeout(corte);
      const restante = prazo - (Date.now() - inicio);
      const r = restante >= 2_000 ? await tentarReservaGroq(partes, restante) : null;
      if (r?.ok) {
        void registrarUso(rota);
        return encerrar(r);
      }
      if (r && !r.ok) falhas.push(`${NOME_RESERVA_GROQ} ${r.status} ${r.erro}`.slice(0, 140));
      return encerrar({ ok: false, status: falha.status, erro: falhas.join(" | "), modelo: falha.modelo });
    };
    const corte = setTimeout(
      () =>
        encerrar({
          ok: false,
          status: 504,
          erro: (falhas.join(" | ") || "tempo esgotado") + ` (prazo ${prazo / 1000}s)`,
        }),
      prazo,
    );
    const lancar = (): boolean => {
      if (acabou || proximo >= ordem.length) return false;
      const modelo = ordem[proximo++] as string;
      andando += 1;
      void chamarModelo(chave, modelo, partes, ctrl.signal).then((r) => {
        andando -= 1;
        if (acabou) return;
        if (r.ok) {
          void registrarUso(rota);
          return encerrar(r);
        }
        falhas.push(`${modelo} ${r.status} ${r.erro}`.slice(0, 140));
        if (!lancar() && andando === 0) {
          /* FASE 5: fila do Google esgotada sem resposta boa: a reserva
             Groq tenta no tempo que resta do prazo. */
          void encerrarComReserva({
            ok: false,
            status: r.status,
            erro: falhas.join(" | "),
            modelo,
          });
        }
      });
      return true;
    };
    /* iniciais > 1: varios modelos saem juntos (segunda conferencia com o
       Gemma desde o inicio, 28/09); vale a primeira resposta boa. */
    for (let k = 0; k < Math.max(1, opcoes.iniciais ?? 1); k++) lancar();
    escalona = setTimeout(() => lancar(), ESCALONA_MS);
  });
}

function lerJson<T>(texto: string): T | null {
  try {
    return JSON.parse(texto) as T;
  } catch {
    const m = /\{[\s\S]*\}/.exec(texto);
    if (!m) return null;
    try {
      return JSON.parse(m[0]) as T;
    } catch {
      return null;
    }
  }
}

export type Conferencia =
  | {
      ok: true;
      modelo: string;
      descricaoOriginal: string | null;
      alertaOriginal?: string | null;
      iguais: number[];
      avaliacao: Array<{
        indice: number;
        igual: boolean;
        confianca: number;
        motivo: string;
        semFoto: boolean;
        parecido?: boolean;
        mesmaFoto?: boolean;
        semelhanca?: number | null;
        vantagem?: string | null;
        qualidade?: string | null;
        qualidadeMotivo?: string | null;
        desvantagens?: string[] | null;
      }>;
    }
  | {
      ok: false;
      status: number;
      erro: string;
      modelo?: string;
      /* Vereditos "diferente" ja dados quando so a confirmacao falhou: sao
         guardados, e a proxima tentativa so confere o que falta. */
      parcial?: Array<{
        indice: number;
        igual: boolean;
        confianca: number;
        motivo: string;
        semFoto: boolean;
        parecido?: boolean;
        mesmaFoto?: boolean;
        semelhanca?: number | null;
        vantagem?: string | null;
        qualidade?: string | null;
        qualidadeMotivo?: string | null;
        desvantagens?: string[] | null;
      }>;
    };

/* VEREDITOS GUARDADOS (custo zero, pedido do Weslei): cada par "anúncio
   original x candidato" conferido pela Gemini fica na tabela ia_vereditos por
   30 dias. Na próxima consulta com o mesmo par, a resposta vem do banco e não
   gasta cota da API. Só vai para a Gemini o que nunca foi conferido. */
/* parecido: NAO e o mesmo produto, mas e uma alternativa honesta (mesmo tipo
   e funcao, mesma compatibilidade/tamanho; muda marca, cor ou detalhe). O site
   mostra separado, com o aviso "nao e o mesmo produto" (Weslei, 25/09). */
type Veredito = {
  igual: boolean;
  confianca: number;
  motivo: string;
  parecido?: boolean;
  mesmaFoto?: boolean;
  semelhanca?: number | null;
  qualidade?: string | null;
  qualidadeMotivo?: string | null;
  desvantagens?: string[] | null;
};

async function vereditosGuardados(original: string, chaves: string[]) {
  const mapa = new Map<string, Veredito>();
  if (!original || !chaves.length) return mapa;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("ia_vereditos" as never)
      .select(
        "chave_candidato,igual,confianca,motivo,parecido,mesma_foto,semelhanca,qualidade,qualidade_motivo,desvantagens",
      )
      .eq("chave_original" as never, original as never)
      .in("chave_candidato" as never, chaves as never)
      .gte(
        "criado_em" as never,
        new Date(Math.max(Date.now() - 30 * 86400_000, REGRAS_DESDE)).toISOString() as never,
      );
    for (const l of (data ?? []) as Array<
      {
        chave_candidato: string;
        mesma_foto?: boolean | null;
        semelhanca?: number | null;
        qualidade_motivo?: string | null;
      } & Veredito
    >) {
      /* Parecido guardado antes do veredito de qualidade (05/10) é
         conferido de novo: sem ele não pode virar recomendação. */
      if (l.parecido === true && !l.qualidade) continue;
      mapa.set(l.chave_candidato, {
        igual: l.igual,
        confianca: l.confianca,
        motivo: l.motivo,
        parecido: l.parecido === true,
        mesmaFoto: l.mesma_foto === true,
        semelhanca: l.semelhanca ?? null,
        qualidade: l.qualidade ?? null,
        qualidadeMotivo: l.qualidade_motivo ?? null,
        desvantagens: Array.isArray(l.desvantagens) ? l.desvantagens : null,
      });
    }
  } catch {
    /* sem cache: confere tudo */
  }
  return mapa;
}

async function guardarVereditos(
  original: string,
  linhas: Array<{ chave: string } & Veredito>,
  modelo: string,
) {
  if (!original || !linhas.length) return;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("ia_vereditos" as never).upsert(
      linhas.map((l) => ({
        chave_original: original,
        chave_candidato: l.chave,
        igual: l.igual,
        confianca: l.confianca,
        motivo: l.motivo,
        parecido: l.parecido === true,
        mesma_foto: l.mesmaFoto === true,
        semelhanca: l.semelhanca ?? null,
        qualidade: l.qualidade ?? null,
        qualidade_motivo: l.qualidadeMotivo ?? null,
        desvantagens: l.desvantagens ?? null,
        modelo,
        criado_em: new Date().toISOString(),
      })) as never,
    );
  } catch {
    /* só cache */
  }
}

/* SEGUNDO SINAL (09/12, N1): a foto diz se o candidato PARECE o mesmo
   produto; o titulo e os atributos confirmam se ELE E o mesmo. Foto
   sozinha nao decide mais: mesma foto com outro modelo (iPhone 15 x 16),
   outra voltagem ou outra marca/versao derruba o igual, diga a IA o que
   disser. */
export type SegundoSinal = { ok: boolean; motivo: string | null; descartar: boolean };

export function segundoSinal(original: Anuncio, candidato: Anuncio): SegundoSinal {
  const trava = travaDeComparacao(original.titulo, candidato.titulo);
  if (trava && "descartar" in trava)
    return { ok: false, motivo: trava.descartar, descartar: true };
  if (trava) return { ok: false, motivo: trava.muda, descartar: false };
  const modelo = diferencaDeModelo(original.titulo, candidato.titulo);
  if (modelo) return { ok: false, motivo: modelo, descartar: false };
  const texto = (a: Anuncio) => [a.titulo, a.fatos].filter(Boolean).join(" ");
  const vo = voltagemDoTexto(texto(original));
  const vc = voltagemDoTexto(texto(candidato));
  if (vo && vc && vo !== vc && vo !== "bivolt" && vc !== "bivolt")
    return { ok: false, motivo: `Voltagem: ${vo} V -> ${vc} V`, descartar: false };
  return { ok: true, motivo: null, descartar: false };
}

export type VereditoFoto = {
  igual: boolean;
  confianca: number;
  parecido?: boolean;
  mesmaFoto?: boolean;
  motivo: string;
};

/** Veredito final do candidato: foto + segundo sinal + faixa de confianca.
    - confianca < 80: nao e igual (mantem o parecido que a foto deu);
    - 80-89 (quarentena): vira parecido, nunca igual, nunca recomendado;
    - 90+ com o segundo sinal reprovando: nao e igual (parecido, salvo
      descarte: outra marca ou peca no lugar do aparelho nem parecido e);
    - 90+ com o segundo sinal aprovando: mesmo produto. */
export function vereditoFinal(
  original: Anuncio,
  candidato: Anuncio,
  v: VereditoFoto,
): { igual: boolean; parecido: boolean; motivo: string } {
  if (!v.igual) return { igual: false, parecido: v.parecido === true, motivo: v.motivo };
  if (v.confianca < CONFIANCA_QUARENTENA)
    return {
      igual: false,
      parecido: v.parecido === true,
      motivo: `confianca ${v.confianca} abaixo do minimo ${CONFIANCA_MINIMA}: ${v.motivo}`.slice(0, 140),
    };
  if (v.confianca < CONFIANCA_MINIMA)
    return {
      igual: false,
      parecido: true,
      motivo: `quarentena (confianca ${v.confianca} entre ${CONFIANCA_QUARENTENA} e ${CONFIANCA_MINIMA - 1}): ${v.motivo}`.slice(0, 140),
    };
  const s = segundoSinal(original, candidato);
  if (!s.ok)
    return {
      igual: false,
      parecido: !s.descartar,
      motivo: [s.motivo, v.motivo].filter(Boolean).join("; ").slice(0, 140),
    };
  return { igual: true, parecido: false, motivo: v.motivo };
}

/* Entrada da avaliacao decidida sem VLM (degrau 1 ou 3): mesmo formato
   da avaliacao da conferencia, sem o `guardado` do cache. */
type VereditoDecidido = {
  indice: number;
  igual: boolean;
  confianca: number;
  motivo: string;
  semFoto: boolean;
  parecido?: boolean;
  mesmaFoto?: boolean;
  semelhanca?: number | null;
};

/* FASE 3 (degrau 3): veredito por regra quando nao ha cota de VLM. O
   candidato nunca vira "mesmo produto" sem foto conferida: fica como
   parecido quando nada no titulo contradiz, com o selo "nao conferido
   por foto" no motivo. Nao e guardado em `ia_vereditos`: amanha, com
   cota, ele e conferido de verdade. */
function vereditoPorRegra(
  original: Anuncio,
  candidato: Anuncio,
  indice: number,
): VereditoDecidido {
  const s = segundoSinal(original, candidato);
  return {
    indice,
    igual: false,
    confianca: 0,
    motivo: "n├úo conferido por foto (cota do dia esgotada)",
    semFoto: false,
    parecido: s.ok,
    mesmaFoto: false,
    semelhanca: null,
  };
}

function base64DaParte(parte: Parte | null): string | null {
  if (!parte || !("inline_data" in parte)) return null;
  return parte.inline_data.data;
}

/* FASE 3 (degrau 1): embedding primeiro, quando o provedor local esta
   configurado. Decide os casos claros (muito parecido ou muito
   diferente); a duvida e a falta de foto voltam para o VLM. O "igual"
   do embedding passa pelos mesmos portoes de regra abaixo (segundo
   sinal, peca, trava de comparacao) e so vale com a confirmacao do
   titulo/atributos: e a confirmacao por regra que o plano aceita no
   lugar da segunda conferencia por VLM. */
async function triagemPorEmbedding(
  original: Anuncio,
  faltam: Array<{ c: Anuncio & { chave?: string | null | undefined }; i: number }>,
): Promise<Map<number, { entrada: VereditoDecidido; chave: string }>> {
  const mapa = new Map<number, { entrada: VereditoDecidido; chave: string }>();
  const provedor = provedorEmbeddingsPadrao();
  if (!provedor || !faltam.length) return mapa;
  const baseOriginal = base64DaParte(await imagem(original.imagem));
  if (!baseOriginal) return mapa;
  const chaveOriginal = chaveCacheEmbedding(original.imagem ?? "");
  for (const f of faltam) {
    const baseCandidato = base64DaParte(await imagem(f.c.imagem, f.c.fotoGoogle === true));
    if (!baseCandidato) continue;
    const r = await compararFotosPorEmbedding(
      provedor,
      { base64: baseOriginal, chaveCache: chaveOriginal },
      { base64: baseCandidato, chaveCache: chaveCacheEmbedding(f.c.imagem ?? "") },
    );
    if (!r || r.decisao === "duvida") continue;
    const chave = (f.c.chave ?? "").trim();
    if (r.decisao === "igual") {
      mapa.set(f.i, {
        entrada: {
          indice: f.i,
          igual: true,
          confianca: 95,
          motivo: `foto muito parecida (embedding ${r.similaridade.toFixed(2)})`,
          semFoto: false,
          parecido: false,
          mesmaFoto: r.similaridade >= 0.99,
          semelhanca: Math.round(r.similaridade * 100),
        },
        chave,
      });
    } else {
      const s = segundoSinal(original, f.c);
      mapa.set(f.i, {
        entrada: {
          indice: f.i,
          igual: false,
          confianca: 90,
          motivo: `foto muito diferente (embedding ${r.similaridade.toFixed(2)})`,
          semFoto: false,
          parecido: s.ok,
          mesmaFoto: false,
          semelhanca: Math.round(r.similaridade * 100),
        },
        chave,
      });
    }
  }
  return mapa;
}

export async function conferirMesmoProduto(
  original: Anuncio & { chave?: string | null | undefined },
  candidatos: Array<Anuncio & { chave?: string | null | undefined }>,
): Promise<Conferencia & { guardados?: number }> {
  await carregarCotas();
  const lista = candidatos.slice(0, 12);
  const chaveOriginal = (original.chave ?? "").trim();
  const guardados = await vereditosGuardados(
    chaveOriginal,
    lista.map((c) => (c.chave ?? "").trim()).filter(Boolean),
  );
  const faltam = lista
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !guardados.has((c.chave ?? "").trim()));

  /* FASE 3 (degrau 1): embedding primeiro, quando o provedor local esta
     configurado. Casos claros sao decididos aqui e nem chegam ao VLM;
     so a duvida vai para a conferencia. Sem provedor, `porEmbedding`
     fica vazio e nada muda. */
  const porEmbedding = await triagemPorEmbedding(original, faltam);
  const paraVlm = faltam.filter((f) => !porEmbedding.has(f.i));
  const vereditosRegra: VereditoDecidido[] = [];
  let novo: Conferencia | null = null;
  let modeloRegra: string | null = null;
  if (paraVlm.length) {
    /* FASE 3 (degrau 3): sem cota, nada de VLM: a resposta e a regra. */
    if (!(await temCota("conferir-foto"))) {
      for (const f of paraVlm) vereditosRegra.push(vereditoPorRegra(original, f.c, f.i));
      modeloRegra = "regra";
    } else {
      novo = await conferirSemGuardar(
        original,
        paraVlm.map((f) => f.c),
      );
      if (!novo.ok) {
        if (novo.status === 429) {
          /* Cota acabou no meio da conferencia: o que ja veio (parcial)
             vale; o que falta vai por regra, em vez de erro na tela. */
          const comParcial = new Set((novo.parcial ?? []).map((a) => a.indice));
          for (const [k, f] of paraVlm.entries())
            if (!comParcial.has(k)) vereditosRegra.push(vereditoPorRegra(original, f.c, f.i));
          modeloRegra = "regra";
        } else {
          const negativos = (novo.parcial ?? [])
            .map((a) => ({ a, f: paraVlm[a.indice] }))
            .filter(({ a, f }) => f && !a.igual && !a.semFoto && (f.c.chave ?? "").trim());
          await guardarVereditos(
            chaveOriginal,
            negativos.map(({ a, f }) => ({
              chave: (f?.c.chave ?? "").trim(),
              igual: false,
              confianca: a.confianca,
              motivo: a.motivo,
              parecido: a.parecido === true,
              mesmaFoto: a.mesmaFoto === true,
              semelhanca: a.semelhanca ?? null,
            })),
            novo.modelo ?? "parcial",
          );
          return novo;
        }
      }
    }
  }

  const avaliacao: Array<{
    indice: number;
    igual: boolean;
    confianca: number;
    motivo: string;
    semFoto: boolean;
    guardado?: boolean;
    parecido?: boolean;
    mesmaFoto?: boolean;
    semelhanca?: number | null;
    vantagem?: string | null;
    qualidade?: string | null;
    qualidadeMotivo?: string | null;
    desvantagens?: string[] | null;
  }> = [];
  lista.forEach((c, i) => {
    const g = guardados.get((c.chave ?? "").trim());
    if (g) avaliacao.push({ indice: i, ...g, semFoto: false, guardado: true });
  });
  const paraGuardar: Array<{ chave: string } & Veredito> = [];
  if (novo && novo.ok) {
    for (const a of novo.avaliacao) {
      const f = paraVlm[a.indice];
      if (!f) continue;
      avaliacao.push({ ...a, indice: f.i });
      const chave = (f.c.chave ?? "").trim();
      /* Sem foto não é veredito de verdade: não guarda. */
      if (chave && !a.semFoto)
        paraGuardar.push({
          chave,
          igual: a.igual,
          confianca: a.confianca,
          motivo: a.motivo,
          parecido: a.parecido === true,
          mesmaFoto: a.mesmaFoto === true,
          semelhanca: a.semelhanca ?? null,
          qualidade: a.qualidade ?? null,
          qualidadeMotivo: a.qualidadeMotivo ?? null,
          desvantagens: a.desvantagens ?? null,
        });
    }
    await guardarVereditos(chaveOriginal, paraGuardar, novo.modelo);
  }
  /* FASE 3: o parcial que veio antes da cota acabar vale, junto com os
     vereditos do embedding (degrau 1) e da regra (degrau 3). Todos passam
     pelos mesmos portoes abaixo (condicao, peca, trava, veredito final). */
  if (novo && !novo.ok && novo.parcial?.length) {
    for (const a of novo.parcial) {
      const f = paraVlm[a.indice];
      if (!f) continue;
      avaliacao.push({ ...a, indice: f.i });
    }
  }
  for (const { entrada } of porEmbedding.values()) avaliacao.push(entrada);
  for (const entrada of vereditosRegra) avaliacao.push(entrada);
  if (chaveOriginal && porEmbedding.size) {
    await guardarVereditos(
      chaveOriginal,
      [...porEmbedding.values()]
        .filter(({ chave }) => chave)
        .map(({ entrada, chave }) => ({
          chave,
          igual: entrada.igual,
          confianca: entrada.confianca,
          motivo: entrada.motivo,
          parecido: entrada.parecido === true,
          mesmaFoto: entrada.mesmaFoto === true,
          semelhanca: entrada.semelhanca ?? null,
        })),
      "embedding",
    );
  }
  /* Condicao diferente no titulo (usado x novo) derruba o igual. */
  const condOriginal = condicaoDoTitulo(original.titulo);
  for (const a of avaliacao) {
    const cond = condicaoDoTitulo(lista[a.indice]?.titulo);
    if (a.igual && cond && cond !== condOriginal) {
      a.igual = false;
      a.parecido = true;
      a.motivo = `Condição diferente (${cond})`;
    }
  }
  /* Peca no lugar do aparelho (pedido 535): nunca igual, diga a IA o que disser. */
  for (const a of avaliacao) {
    if (pecaNoLugarDoAparelho(original.titulo, lista[a.indice]?.titulo)) {
      a.igual = false;
      a.parecido = true;
      a.motivo = MUDA_PECA;
    }
  }
  /* Comparison shield by title (07/11): rival brand or accessory leaves;
     same line with another number/tier is only similar. */
  for (const a of avaliacao) {
    const t = travaDeComparacao(original.titulo, lista[a.indice]?.titulo);
    if (!t) continue;
    a.igual = false;
    if ("descartar" in t) {
      a.parecido = false;
      a.motivo = t.descartar;
    } else {
      a.parecido = true;
      if (!/\bmodelo\b/i.test(a.motivo)) a.motivo = [t.muda, a.motivo].filter(Boolean).join("; ");
    }
  }
  /* QUARENTENA + SEGUNDO SINAL (09/12, N1): vale tambem para o veredito
     guardado (igual com 80-89, de antes da regra) e para o veredito novo.
     A foto sozinha nao basta: titulo e atributos confirmam. Em quarentena
     o candidato vira parecido e nunca entra em `iguais`. */
  for (const a of avaliacao) {
    if (!a.igual) continue;
    const f = vereditoFinal(original, lista[a.indice] ?? {}, a);
    a.igual = f.igual;
    a.parecido = f.parecido;
    a.motivo = f.motivo;
  }
  const iguais = avaliacao
    .filter((a) => a.igual && a.confianca >= CONFIANCA_MINIMA && !a.semFoto)
    .map((a) => a.indice);
  for (const a of avaliacao) if (a.igual || a.semFoto) a.parecido = false;
  return {
    ok: true,
    modelo:
      novo && novo.ok ? novo.modelo : (modeloRegra ?? (porEmbedding.size ? "embedding" : "guardado")),
    descricaoOriginal: novo && novo.ok ? novo.descricaoOriginal : null,
    alertaOriginal: novo && novo.ok ? (novo.alertaOriginal ?? null) : null,
    iguais,
    avaliacao,
    guardados: guardados.size,
  };
}

async function conferirSemGuardar(original: Anuncio, candidatos: Anuncio[]): Promise<Conferencia> {
  const lista = candidatos.slice(0, 12);
  /* Tudo (fotos + conferencia + confirmacao) cabe em 21 s: a extensao espera
     o servidor por 26 s. */
  const t0 = Date.now();
  const [fotoOriginal, ...fotos] = await Promise.all([
    imagem(original.imagem),
    ...lista.map((c) => imagem(c.imagem, c.fotoGoogle === true)),
  ]);

  const pedido: Parte = {
    text:
      "Voce confere anuncios para um comparador de precos. O cliente vai comprar o produto do ANUNCIO ORIGINAL " +
      "e so pode ver outra loja como mesmo produto se o PRODUTO for o mesmo. Cada vendedor faz a propria foto: " +
      "fundo, angulo, montagem, textos, selos, enfeites e quantas unidades aparecem na foto NAO importam.\n" +
      "Passo 1: descreva o PRODUTO do original (foto e titulo): tipo, marca e modelo, cor e acabamento do proprio " +
      "produto, material, formato, tamanho/volume, compatibilidade (modelo do celular, voltagem) e quantidade do kit.\n" +
      "Passo 2: para cada CANDIDATO, use a foto e o titulo dele. E o mesmo produto quando tipo, marca/modelo (se o " +
      "original tem marca), cor e acabamento do produto, tamanho, compatibilidade e quantidade batem. Detalhe que so " +
      "nao aparece na foto do candidato NAO e diferenca (ex.: gravacao pequena que o angulo nao mostra), se o titulo " +
      "e o resto confirmam. Diferenca e o que CONTRADIZ o original: outra marca, outra cor ou borda do produto " +
      "(capinha transparente com borda preta x capinha toda transparente), outro modelo compativel, outro tamanho, " +
      "outra quantidade, acessorio vendido junto (ex.: pelicula). Anuncio que atende varios modelos so e igual se " +
      "citar o mesmo modelo do original. Candidato sem foto: igual=false. Ignore preco, loja e propaganda.\n" +
      REGRA_NOMES +
      REGRA_CATEGORIAS +
      "Em diferencas liste so essas contradicoes (vazio se nenhuma). igual=true so com diferencas vazia. Escreva cada diferenca como 'Campo: valor do original -> valor do candidato' (ex.: 'Cor: branco -> preto', 'Capacidade: 500 L -> 477 L').\n" +
      "vantagem: o que o candidato oferece A MAIS que o original, de forma objetiva e curta (conjunto completo x so " +
      "uma peca, kit com mais unidades, volume maior, versao superior); vazio quando nao ha.\n" +
      "qualidade: compare a QUALIDADE do candidato com a do original, pelo que os dois informam (titulo, ficha, " +
      "foto) e pelo que se sabe do modelo/linha: inferior quando e objetivamente pior em algo que importa no uso " +
      "(resolucao nativa menor, menos brilho, capacidade, potencia, memoria ou armazenamento, material inferior, " +
      "versao de entrada ou mini da linha, marca generica no lugar de marca reconhecida); superior quando e melhor " +
      "nisso; equivalente quando atende o mesmo uso com o mesmo nivel; incerta quando nao da para afirmar. Nunca use " +
      "o preco para julgar. qualidade_motivo: curto, com o dado que sustenta (ex.: 'Resolucao nativa: 1080p -> " +
      "720p', 'Mesma linha, muda so a cor').\n" +
      "desvantagens: pense como um COMPRADOR cuidadoso que vai usar o produto e olhe TUDO (foto, titulo, ficha, " +
      "descricao), nao so a foto. Liste curto o que o candidato tem PIOR ou A MENOS que o original e pesa na compra " +
      "(ex.: 'Sem controle remoto', 'Resolucao: 1080p -> 720p', 'Material: metal -> plastico', 'Marca generica', " +
      "'Garantia: 12 meses -> 3 meses'). So o que os dados mostram, sem suposicao; [] quando nao ha.\n" +
      "original_contradiz: texto curto quando o PROPRIO anuncio original se contradiz, com a foto mostrando outro " +
      "produto que o titulo, a ficha ou a descricao descrevem (outro modelo, cor, tecido, quantidade); vazio quando " +
      "batem. Foto ilustrativa, angulo ou fundo nao contam.\n" +
      "parecido=true quando NAO e o mesmo produto mas serve como alternativa: mesmo tipo e mesma funcao, mesma " +
      "compatibilidade (mesmo modelo de celular, mesma voltagem, mesmo tamanho) e quantidade parecida; muda so " +
      "marca, cor, estampa ou detalhe. Outro modelo de celular, outro tamanho ou outro tipo de produto: parecido=false.\n" +
      'Responda so JSON: {"descricao_original":"...","original_contradiz":"","candidatos":[{"indice":0,"diferencas":["..."],"igual":false,"parecido":false,"mesma_foto":false,"semelhanca":0,"vantagem":"","qualidade":"equivalente","qualidade_motivo":"","desvantagens":[],"confianca":0-100,"motivo":"curto"}]}',
  };

  /* Dois lotes em paralelo (27/09): 8 candidatos de uma vez passaram do
     prazo de 13 s com a regra de roupa/mesma foto; metade em cada chamada
     responde bem antes. Cada lote leva o original e os seus candidatos. */
  const lote = (idx: number[]): Parte[] => {
    const p: Parte[] = [
      pedido,
      {
        text:
          "ANUNCIO ORIGINAL: " +
          (original.titulo ?? "") +
          (fotoOriginal ? "" : " (sem foto)") +
          fatosDoOriginal(original),
      },
    ];
    if (fotoOriginal) p.push(fotoOriginal);
    idx.forEach((i, k) => {
      p.push({
        text: `CANDIDATO ${k}: ${lista[i]?.titulo ?? "(sem titulo)"}${fotos[i] ? "" : " (sem foto)"}`,
      });
      const f = fotos[i];
      if (f) p.push(f);
    });
    return p;
  };
  /* SO O GEMMA (05/10, cota diaria da Gemini acabou): medido em producao, a
     conferencia com 4 candidatos nao respondia em 12,6 s e a consulta saia
     sem nenhum parecido. Diagnostico (?diag=1): gemma-4-31b-it da erro 500
     com foto e passa de 30 s so com texto; gemma-4-26b-a4b-it respondeu com
     foto em 6,2 s, e em 1,3 s com o raciocinio no minimo (thinkingLevel
     "minimal"). Sem Gemini: so o 26b, ate 9 candidatos (os primeiros da
     lista, que ja vem com os mais baratos na frente), lotes de 3 e prazo de
     20 s. */
  const soGemma = ordemDosModelos().every(ehGemma);
  const todos = lista.map((_, i) => i).slice(0, soGemma ? 9 : lista.length);
  const porLote = soGemma ? 3 : 4;
  /* Lotes de ate 4 em paralelo (12 candidatos = 3 chamadas; garimpo, 27/09). */
  const lotes: number[][] = [];
  for (let k = 0; k < todos.length; k += porLote) lotes.push(todos.slice(k, k + porLote));
  const prazo1 = Math.max(4_000, (soGemma ? 20_000 : 13_000) - (Date.now() - t0));
  const respostas = await Promise.all(
    lotes.map((idx) =>
      gerar(
        lote(idx),
        soGemma ? { prazo: prazo1, ordem: ["gemma-4-26b-a4b-it"] } : { prazo: prazo1 },
      ),
    ),
  );
  /* Um lote que falhou (cota, tempo) nao derruba os outros (28/09: um dos 3
     lotes passou do prazo e a consulta inteira ficou sem conferencia). Os
     candidatos dele so ficam sem veredito. Todos falharam: devolve a falha. */
  const boas = respostas.filter((x): x is Extract<Resultado, { ok: true }> => x.ok);
  if (!boas.length) return respostas[0] as Extract<Resultado, { ok: false }>;
  const r = boas[0] as Extract<Resultado, { ok: true }>;
  const vereditos: VereditoIA[] = [];
  let descricaoIA: string | undefined;
  /* ANUNCIO QUE SE CONTRADIZ (28/09, agasalho da SHOPMASP: foto do conjunto
     Woven, descricao "malha macia" do Basic 3S tricot). O site avisa o
     cliente em vez de fingir certeza. */
  let alertaOriginal: string | null = null;
  for (let n = 0; n < lotes.length; n++) {
    const rn = respostas[n] as Resultado;
    if (!rn.ok) continue;
    const on = lerJson<{
      descricao_original?: string;
      original_contradiz?: string;
      candidatos?: VereditoIA[];
    }>(rn.texto);
    if (!on || !Array.isArray(on.candidatos)) continue;
    descricaoIA ??= on.descricao_original;
    const contradiz = String(on.original_contradiz ?? "").trim();
    if (!alertaOriginal && contradiz.length >= 12) alertaOriginal = contradiz.slice(0, 220);
    const idx = lotes[n] as number[];
    for (const c of on.candidatos) {
      const g = Number.isInteger(c.indice) ? idx[c.indice as number] : undefined;
      if (g !== undefined) vereditos.push({ ...c, indice: g });
    }
  }
  const obj = { descricao_original: descricaoIA, candidatos: vereditos };

  const avaliacao = lerVereditos(obj.candidatos, lista.length).map((a) => ({
    ...a,
    semFoto: !fotos[a.indice],
  }));
  const descricao = obj.descricao_original ? String(obj.descricao_original).slice(0, 400) : null;

  /* SEGUNDA OPINIAO (25/09): o flash-lite aprovou uma capinha "slim toda
     transparente" como igual a uma capinha de acrilico com borda preta (90%),
     sem citar a borda. Todo "igual" passa por uma segunda conferencia, de
     preferencia de OUTRO modelo, comparando foto com foto e listando as
     diferencas. So fica igual o que as duas aprovarem. */
  /* "Igual" abaixo do minimo do modelo (Gemma: 90) nao conta como igual:
     sem isso ele escapava da segunda conferencia e passava no filtro final. */
  for (const a of avaliacao) {
    if (a.igual && a.confianca < confiancaMinima(r.modelo)) {
      a.igual = false;
      a.parecido = true;
      a.motivo =
        `confianca ${a.confianca} abaixo de ${confiancaMinima(r.modelo)}: ${a.motivo}`.slice(
          0,
          140,
        );
    }
  }
  const positivos = avaliacao.filter((a) => a.igual && !a.semFoto && fotoOriginal);
  /* REVISAO (27/09): reprovado com a MESMA foto do original vai junto para a
     segunda conferencia, com o motivo da primeira. Os mais parecidos primeiro. */
  const revisar = fotoOriginal
    ? avaliacao
        .filter((a) => !a.igual && a.mesmaFoto && !a.semFoto)
        .sort((x, y) => (y.semelhanca ?? 0) - (x.semelhanca ?? 0))
        .slice(0, MAX_REVISAO)
    : [];
  const paraSegunda = [...positivos, ...revisar];
  if (paraSegunda.length && fotoOriginal) {
    const resta = (soGemma ? 25_000 : 21_000) - (Date.now() - t0);
    const semConfirmar = (erro: string): Conferencia => ({
      ok: false,
      status: 504,
      erro: "confirmacao: " + erro,
      modelo: r.modelo,
      parcial: avaliacao,
    });
    /* Sem "igual" a confirmar, falha na revisao nao derruba a consulta: os
       revisados so continuam em "Parecidos". */
    let r2: Resultado | null = null;
    if (resta < 4_000) {
      if (positivos.length) return semConfirmar("sem tempo");
    } else {
      const confirmacao: Parte[] = [
        {
          text:
            "Segunda conferencia. O cliente vai comprar o ANUNCIO ORIGINAL. Outra conferencia achou que os CANDIDATOS " +
            "abaixo sao o mesmo PRODUTO: confirme ou derrube cada um. Os marcados REVISAR foram reprovados por ela " +
            "apesar de a foto ser a mesma do original: veja o motivo dado e decida se e contradicao real ou so nome " +
            "diferente no titulo.\n" +
            "Cada vendedor faz a propria foto: fundo, angulo, montagem, textos, selos e enfeites NAO contam, nem detalhe " +
            "que so nao aparece na foto. Liste em diferencas o que CONTRADIZ o original no produto: outra marca, outra cor " +
            "ou borda, outro material ou formato, outro modelo compativel, outro tamanho ou volume, outra quantidade, " +
            "acessorio vendido junto (pelicula, cabo).\n" +
            REGRA_NOMES +
            REGRA_CATEGORIAS +
            "igual=true somente sem nenhuma contradicao. Contradicao real na duvida: igual=false. Escreva cada diferenca como 'Campo: valor do original -> valor do candidato' (ex.: 'Cor: branco -> preto', 'Capacidade: 500 L -> 477 L').\n" +
            'Responda so JSON: {"candidatos":[{"indice":0,"diferencas":["..."],"igual":false,"parecido":true,"mesma_foto":false,"semelhanca":0,"confianca":0-100,"motivo":"curto"}]}',
        },
        {
          text:
            "ANUNCIO ORIGINAL: " +
            (original.titulo ?? "") +
            fatosDoOriginal(original) +
            (descricao ? "\nDescricao da foto do original: " + descricao : ""),
        },
        fotoOriginal,
      ];
      paraSegunda.forEach((a, k) => {
        const rev = k >= positivos.length;
        confirmacao.push({
          text:
            `CANDIDATO ${k}: ${lista[a.indice]?.titulo ?? "(sem titulo)"}` +
            (rev ? ` (REVISAR; a primeira conferencia disse: ${a.motivo.slice(0, 120)})` : ""),
        });
        const f = fotos[a.indice];
        if (f) confirmacao.push(f);
      });
      /* Outro Gemini primeiro; o mesmo Gemini depois; Gemma so no fim. */
      const base = ordemDosModelos();
      /* Segunda opiniao de OUTRO modelo: os outros Gemini com cota, depois o
         Gemma (Weslei, 28/09: "lembre de usar o Gemma"; cota propria, minimo
         90) e so no fim o mesmo modelo da primeira conferencia. */
      const outroPrimeiro = [
        ...base.filter((m) => m !== r.modelo && !ehGemma(m)),
        ...base.filter((m) => m !== r.modelo && ehGemma(m)),
        r.modelo,
      ];
      /* Dois modelos saem juntos: com os outros Gemini sem cota, sao o Gemma e
         o proximo da fila, e o Gemma tem o prazo inteiro (antes entrava no
         fim e nunca chegou a responder). */
      r2 = await gerar(confirmacao, {
        ordem: outroPrimeiro,
        prazo: Math.min(9_000, resta),
        iniciais: 2,
      });
      if (!r2.ok && positivos.length) return semConfirmar(`${r2.status} ${r2.erro}`);
    }
    const obj2 = r2 && r2.ok ? lerJson<{ candidatos?: VereditoIA[] }>(r2.texto) : null;
    if (r2 && r2.ok && (!obj2 || !Array.isArray(obj2.candidatos)) && positivos.length)
      return semConfirmar("JSON invalido");
    const modelo2 = r2 && r2.ok ? r2.modelo : "";
    const segunda = new Map(
      obj2 && Array.isArray(obj2.candidatos)
        ? lerVereditos(obj2.candidatos, paraSegunda.length).map((v) => [v.indice, v])
        : [],
    );
    positivos.forEach((a, k) => {
      const v = segunda.get(k);
      if (v && v.igual && v.confianca >= confiancaMinima(modelo2)) {
        a.confianca = Math.min(a.confianca, v.confianca);
        a.motivo = `${a.motivo.slice(0, 95)} | confirmado (${modelo2})`;
      } else {
        a.igual = false;
        a.parecido = v ? v.parecido : true;
        a.motivo = (v?.motivo || "a segunda conferencia nao confirmou").slice(0, 140);
      }
    });
    revisar.forEach((a, n) => {
      const v = segunda.get(positivos.length + n);
      if (!v) return;
      if (v.semelhanca != null) a.semelhanca = Math.max(a.semelhanca ?? 0, v.semelhanca);
      if (
        v.igual &&
        v.mesmaFoto &&
        v.confianca >= Math.max(CONFIANCA_REVISAO, confiancaMinima(modelo2))
      ) {
        a.igual = true;
        a.parecido = false;
        a.confianca = v.confianca;
        a.motivo = `mesma foto; ${v.motivo.slice(0, 80)} | revisto (${modelo2})`.slice(0, 140);
      }
    });
  }

  /* A regra final e daqui, nao da IA: sem foto do original ou do candidato,
     ou abaixo da confianca minima, nao passa. */
  const iguais = avaliacao
    .filter((a) => a.igual && a.confianca >= CONFIANCA_MINIMA && !a.semFoto && fotoOriginal)
    .map((a) => a.indice);
  return {
    ok: true,
    modelo: r.modelo,
    descricaoOriginal: descricao,
    alertaOriginal,
    iguais,
    avaliacao,
  };
}

type VereditoIA = {
  indice?: number;
  igual?: boolean;
  confianca?: number;
  motivo?: string;
  diferencas?: unknown;
  parecido?: boolean;
  mesma_foto?: boolean;
  semelhanca?: number;
  vantagem?: string;
  qualidade?: string;
  qualidade_motivo?: string;
  desvantagens?: unknown;
};

const NIVEIS_QUALIDADE = new Set(["superior", "equivalente", "inferior", "incerta"]);

/* Qualquer diferenca listada derruba o "igual", diga a IA o que disser. */
function lerVereditos(lista: VereditoIA[], total: number) {
  return lista
    .filter(
      (c) =>
        Number.isInteger(c.indice) && (c.indice as number) >= 0 && (c.indice as number) < total,
    )
    .map((c) => {
      const todas = Array.isArray(c.diferencas)
        ? c.diferencas.map((d) => String(d ?? "").trim()).filter(Boolean)
        : [];
      /* Toda diferenca listada reprova, ate a especulativa (02/10, pedido 550:
         "pode indicar outra capacidade" era mesmo outro modelo, BRE68AK 477 L,
         com a mesma foto). Especulacao so muda o TEXTO do que muda. */
      const diferencas = todas.filter((d) => !soEspeculacao(d));
      const igual = c.igual === true && todas.length === 0;
      /* Quando nao e igual, o motivo e O QUE MUDA: e o aviso que o site mostra
         nos parecidos. Sem contradicao confirmada, diz isso. */
      const motivo =
        !igual && diferencas.length
          ? diferencas.join("; ")
          : !igual && todas.length
            ? "Não confirmado: " + todas.join("; ")
            : String(c.motivo ?? "") || diferencas.join("; ");
      const sem = Number(c.semelhanca);
      return {
        indice: c.indice as number,
        igual,
        /* "Igual" derrubado por diferenca vira parecido; a mesma foto tambem. */
        parecido: !igual && (c.parecido === true || c.igual === true || c.mesma_foto === true),
        mesmaFoto: c.mesma_foto === true,
        semelhanca: Number.isFinite(sem) ? Math.max(0, Math.min(100, Math.round(sem))) : null,
        vantagem:
          String(c.vantagem ?? "")
            .trim()
            .slice(0, 90) || null,
        /* Qualidade x original (05/10): só os 4 valores aceitos. */
        qualidade: NIVEIS_QUALIDADE.has(String(c.qualidade ?? "").toLowerCase())
          ? String(c.qualidade).toLowerCase()
          : null,
        qualidadeMotivo:
          String(c.qualidade_motivo ?? "")
            .trim()
            .slice(0, 90) || null,
        /* Desvantagens para quem compra (05/10): até 3, curtas. */
        desvantagens: Array.isArray(c.desvantagens)
          ? c.desvantagens
              .map((d) =>
                String(d ?? "")
                  .trim()
                  .slice(0, 80),
              )
              .filter(Boolean)
              .slice(0, 3)
          : [],
        confianca: Math.max(0, Math.min(100, Number(c.confianca) || 0)),
        motivo: cortarNoItem(motivo, 140),
      };
    });
}

/** Corta o "o que muda" no último item completo (10/10, pedido 1110: o corte
    seco em 140 deixava "Alimentação: Pilha ->" sem o valor do candidato). */
export function cortarNoItem(texto: string, max: number) {
  if (texto.length <= max) return texto;
  const corte = texto.slice(0, max);
  const fim = corte.lastIndexOf("; ");
  if (fim > 0) return corte.slice(0, fim);
  return corte.slice(0, max - 1).trimEnd() + "…";
}

export async function termoDeBusca(
  original: Anuncio,
): Promise<
  { ok: true; busca: string; modelo: string } | { ok: false; status: number; erro: string }
> {
  const partes: Parte[] = [
    {
      text:
        "Escreva a melhor busca curta (3 a 8 palavras, sem aspas, sem pontuacao) para achar EXATAMENTE este produto " +
        "em outras lojas de um marketplace brasileiro: marca, linha/modelo, versao, cor quando for parte do produto, " +
        "tamanho/volume/capacidade e compatibilidade quando existirem. Use a foto para confirmar o que e o produto. " +
        'Sem palavras de marketing. Responda so JSON {"busca":"..."}.\nTitulo do anuncio: ' +
        (original.titulo ?? ""),
    },
  ];
  const foto = await imagem(original.imagem);
  if (foto) partes.push(foto);
  const r = await gerar(partes);
  if (!r.ok) return r;
  const obj = lerJson<{ busca?: string }>(r.texto);
  const busca = String(obj?.busca ?? "")
    .replace(/["']/g, "")
    .trim();
  if (busca.length < 6) return { ok: false, status: 502, erro: "busca vazia" };
  return { ok: true, busca: busca.slice(0, 90), modelo: r.modelo };
}

/* Mesma fila de modelos (Gemini e, sem cota, Gemma) para a "Ajuda para
   escolher" do resultado (28/09). */
export { gerar as gerarComModelos, imagem as baixarFoto, lerJson };

/** Diagnostico (05/10): quais modelos Gemma a chave tem e quanto cada um
 *  demora com texto e com uma foto. So nomes, status e tempos; nunca a chave. */
export async function diagnosticoModelos(foto: string | null) {
  const chave = process.env["GEMINI_API_KEY"];
  if (!chave) return { ok: false, erro: "sem chave" };
  let lista: string[] = [];
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "X-goog-api-key": chave },
      signal: AbortSignal.timeout(10_000),
    });
    const j = (await r.json()) as { models?: Array<{ name?: string }> };
    lista = (j.models ?? []).map((m) => (m.name ?? "").replace(/^models\//, ""));
  } catch {
    /* sem lista */
  }
  const gemmas = lista.filter((n) => /^gemma/i.test(n));
  const parte = foto ? await imagem(foto) : null;
  const medir = async (modelo: string, comFoto: boolean) => {
    const t = Date.now();
    const partes: Parte[] = [
      { text: 'Responda so JSON: {"ok":true,"cor":"cor principal da foto"}' },
    ];
    if (comFoto && parte) partes.push(parte);
    const ctrl = new AbortController();
    const corte = setTimeout(() => ctrl.abort(), 30_000);
    const r = await chamarModelo(chave, modelo, partes, ctrl.signal);
    clearTimeout(corte);
    return {
      modelo,
      foto: comFoto && !!parte,
      ok: r.ok,
      status: r.ok ? 200 : r.status,
      erro: r.ok ? null : r.erro.slice(0, 120),
      ms: Date.now() - t,
    };
  };
  /* Mesmo pedido com variações de configuração (raciocínio ligado por
     padrão no Gemma 4 deixa a resposta lenta). */
  const variar = async (nome: string, cfg: Record<string, unknown>) => {
    const t = Date.now();
    const partes: Parte[] = [
      { text: 'Responda so JSON: {"ok":true,"cor":"cor principal da foto"}' },
    ];
    if (parte) partes.push(parte, parte);
    try {
      const r = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemma-4-26b-a4b-it:generateContent",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-goog-api-key": chave },
          body: JSON.stringify({
            contents: [{ role: "user", parts: partes }],
            generationConfig: cfg,
          }),
          signal: AbortSignal.timeout(30_000),
        },
      );
      const j = (await r.json().catch(() => null)) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
        usageMetadata?: Record<string, number>;
        error?: { message?: string };
      } | null;
      const partesR = j?.candidates?.[0]?.content?.parts ?? [];
      return {
        nome,
        status: r.status,
        ms: Date.now() - t,
        pensou: partesR.some((x) => x.thought),
        uso: j?.usageMetadata ?? null,
        erro: j?.error?.message?.slice(0, 120) ?? null,
      };
    } catch (e) {
      return {
        nome,
        status: 504,
        ms: Date.now() - t,
        erro: String((e as Error).message).slice(0, 80),
      };
    }
  };
  const [testes, variacoes] = await Promise.all([
    Promise.all(["gemma-4-26b-a4b-it"].flatMap((m) => [medir(m, false), medir(m, true)])),
    Promise.all([
      variar("padrao", { temperature: 0 }),
      variar("budget0", { temperature: 0, thinkingConfig: { thinkingBudget: 0 } }),
      variar("nivel_minimo", { temperature: 0, thinkingConfig: { thinkingLevel: "minimal" } }),
      variar("nivel_baixo", { temperature: 0, thinkingConfig: { thinkingLevel: "low" } }),
      variar("json", { temperature: 0, responseMimeType: "application/json" }),
    ]),
  ]);
  return { ok: true, gemmasDaChave: gemmas, testes, variacoes };
}
