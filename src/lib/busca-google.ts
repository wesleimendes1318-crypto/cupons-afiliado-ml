/* Anúncios do MESMO produto em outras lojas do Mercado Livre, achados pelo
   GOOGLE (SerpApi), sem nenhuma busca no site do Mercado Livre.

   Por quê (25/09): a busca do site passou a responder "tráfego suspeito"
   para leitura anônima, e anúncio fora do catálogo não aparece na API
   oficial. O Google já indexou esses anúncios: a SerpApi devolve os
   endereços, e a extensão lê só esses poucos anúncios (preço, loja, foto)
   para a Gemini conferir pela foto.

   Plano gratuito da SerpApi tem cota mensal pequena, então:
     - só é chamada quando o catálogo oficial não resolveu;
     - resultado guardado 6 horas por busca (memória do servidor);
     - chave SERPAPI_KEY nos Secrets do Lovable; sem ela, não faz nada. */

import { ehLinkDeAfiliadoAmazon, gerarUrlAfiliadoAmazon } from "@/lib/afiliado";
import type { OfertaExterna } from "@/lib/integracoes/tipos";

/* AMAZON PELA SERPAPI (10/12): sem a Creators API da Amazon, o servidor
   busca o mesmo produto na Amazon Brasil pelo motor orgânico do Google
   (site:amazon.com.br) e gera o link de afiliado a partir do ASIN. A
   Shopee fica fora: o link comum dela falha na prova de dono do filtro
   B4 (só a API de afiliados gera link curto). A foto é a miniatura do
   Google (fotoGoogle): o portão da foto só a aceita para candidatos
   desta fonte. Preço vem do rich snippet e nem todo resultado traz. */
export const amazonSerpapiConfigurada = () => Boolean(process.env["SERPAPI_KEY"]?.trim());

/* Trava de cota da SerpAPI só para a busca multiloja (10/12): o plano
   gratuito tem 250 buscas por mês e a MESMA chave alimenta a busca do
   Google do Mercado Livre. Teto diário conservador, com cache de 6 h por
   termo: no máximo 4 buscas novas por dia. Em memória (zera no deploy);
   a proteção real é o teto baixo mais o cache. Nunca plano pago. */
const TETO_DIARIO_MULTI = 4;
let usoMultiDia = "";
let usoMultiN = 0;

const cacheAmazon = new Map<string, { em: number; lista: OfertaExterna[] }>();

/** Para testes: zera o contador diário e o cache da Amazon via SerpAPI. */
export const _limparCotaSerpapiAmazon = () => {
  usoMultiDia = "";
  usoMultiN = 0;
  cacheAmazon.clear();
};

export async function anunciosAmazonPeloGoogle(
  consulta: string,
  trilha: string[] = [],
): Promise<OfertaExterna[]> {
  const chave = process.env["SERPAPI_KEY"];
  if (!chave) {
    trilha.push("serpapi-amazon sem SERPAPI_KEY");
    return [];
  }
  const q = consulta.replace(/\s+/g, " ").trim().slice(0, 120);
  if (q.length < 6) return [];
  const c = cacheAmazon.get(q);
  if (c && Date.now() - c.em < VALIDADE_MS) {
    trilha.push(`serpapi-amazon cache ${c.lista.length}`);
    return c.lista;
  }
  const hoje = new Date().toISOString().slice(0, 10);
  if (usoMultiDia !== hoje) {
    usoMultiDia = hoje;
    usoMultiN = 0;
  }
  if (usoMultiN >= TETO_DIARIO_MULTI) {
    trilha.push("serpapi-amazon cota diaria esgotada");
    return [];
  }
  const params = new URLSearchParams({
    engine: "google",
    q: `${q} site:amazon.com.br`,
    gl: "br",
    hl: "pt-br",
    google_domain: "google.com.br",
    num: "10",
    api_key: chave,
  });
  try {
    const r = await fetch(`https://serpapi.com/search.json?${params}`, {
      signal: AbortSignal.timeout(12_000),
    });
    const j = (await r.json().catch(() => null)) as {
      organic_results?: Record<string, unknown>[];
      error?: string;
    } | null;
    if (!r.ok || !j) {
      trilha.push(`serpapi-amazon ${r.status} ${String(j?.error ?? "").slice(0, 80)}`);
      return [];
    }
    usoMultiN += 1;
    const vistos = new Set<string>();
    const lista: OfertaExterna[] = [];
    let semPreco = 0;
    let semAsin = 0;
    for (const o of j.organic_results ?? []) {
      const url = String(o["link"] ?? "");
      if (!/^https:\/\/(www\.)?amazon\.com\.br\//i.test(url)) continue;
      /* Só página de produto (o ASIN é o que vira link de afiliado). */
      const link = gerarUrlAfiliadoAmazon(url);
      if (!link || !ehLinkDeAfiliadoAmazon(link)) {
        semAsin += 1;
        continue;
      }
      const asin = /\/dp\/([A-Z0-9]{10})/i.exec(link)?.[1]?.toUpperCase() ?? "";
      if (!asin || vistos.has(asin)) continue;
      vistos.add(asin);
      const titulo = String(o["title"] ?? "")
        .trim()
        .slice(0, 200);
      if (!titulo) continue;
      const preco = precoDe(o);
      if (preco == null) {
        semPreco += 1;
        continue;
      }
      /* Só com miniatura do Google: sem foto o candidato morre no portão
         (semFoto) e só ocuparia uma vaga na conferência. */
      const imagem = typeof o["thumbnail"] === "string" ? (o["thumbnail"] as string) : null;
      if (!imagem) continue;
      lista.push({
        marketplace: "amazon",
        id: asin,
        titulo,
        preco: Math.round(preco * 100) / 100,
        link,
        imagem,
        loja: null,
        freteGratis: null,
        custoFrete: null,
        notaFrete: null,
        selos: [],
        fotoGoogle: true,
      });
      if (lista.length >= 8) break;
    }
    trilha.push(`serpapi-amazon 200 lidos=${lista.length} semPreco=${semPreco} semAsin=${semAsin}`);
    if (cacheAmazon.size > 300) cacheAmazon.clear();
    cacheAmazon.set(q, { em: Date.now(), lista });
    return lista;
  } catch (e) {
    trilha.push(`serpapi-amazon erro ${String((e as Error)?.message ?? e).slice(0, 80)}`);
    return [];
  }
}

export type AnuncioGoogle = {
  url: string;
  item: string;
  titulo: string;
  preco: number | null;
  imagem: string | null;
};

const cache = new Map<string, { em: number; lista: AnuncioGoogle[] }>();
const VALIDADE_MS = 6 * 60 * 60 * 1000;

function itemDoLink(u: string): string | null {
  const w = /[?&#]wid=(MLB\d{6,})/i.exec(u) ?? /item_id(?:%3A|:)(MLB\d{6,})/i.exec(u);
  if (w?.[1]) return w[1].toUpperCase();
  const m = /MLB-?(\d{6,})/i.exec(u);
  return m ? `MLB${m[1]}` : null;
}

function precoDe(r: Record<string, unknown>): number | null {
  const rich = r["rich_snippet"] as
    { top?: { detected_extensions?: Record<string, unknown> } } | undefined;
  const ext = rich?.top?.detected_extensions ?? {};
  const n = Number(ext["price"] ?? ext["extracted_price"]);
  if (Number.isFinite(n) && n > 0) return n;
  const texto = `${String(r["snippet"] ?? "")} ${JSON.stringify(rich ?? "")}`;
  const m = /R\$\s*([\d.]+),(\d{2})/.exec(texto);
  return m ? Number(m[1]!.replace(/\./g, "")) + Number(m[2]) / 100 : null;
}

export async function anunciosPeloGoogle(
  consulta: string,
  trilha: string[],
): Promise<AnuncioGoogle[]> {
  const chave = process.env["SERPAPI_KEY"];
  if (!chave) {
    trilha.push("google sem SERPAPI_KEY");
    return [];
  }
  const q = consulta.replace(/\s+/g, " ").trim().slice(0, 120);
  if (q.length < 6) return [];
  const c = cache.get(q);
  if (c && Date.now() - c.em < VALIDADE_MS) {
    trilha.push(`google cache ${c.lista.length}`);
    return c.lista;
  }
  const params = new URLSearchParams({
    engine: "google",
    q: `${q} site:mercadolivre.com.br`,
    gl: "br",
    hl: "pt-br",
    google_domain: "google.com.br",
    num: "10",
    api_key: chave,
  });
  try {
    const r = await fetch(`https://serpapi.com/search.json?${params}`, {
      signal: AbortSignal.timeout(12_000),
    });
    const j = (await r.json().catch(() => null)) as {
      organic_results?: Record<string, unknown>[];
      error?: string;
    } | null;
    if (!r.ok || !j) {
      trilha.push(`google ${r.status} ${String(j?.error ?? "").slice(0, 80)}`);
      return [];
    }
    const vistos = new Set<string>();
    const lista: AnuncioGoogle[] = [];
    for (const o of j.organic_results ?? []) {
      const url = String(o["link"] ?? "");
      if (!/^https:\/\/([a-z0-9-]+\.)*mercadolivre\.com\.br\//i.test(url)) continue;
      /* Só anúncio de produto (não lista, loja ou perfil). */
      if (/lista\.mercadolivre|\/pagina\/|\/perfil\/|\/social\/|_CustId_/i.test(url)) continue;
      const item = itemDoLink(url);
      const catalogo = /\/p\/(MLB\d{5,})/i.exec(url)?.[1];
      const chaveItem = item ?? catalogo ?? url;
      if (vistos.has(chaveItem)) continue;
      vistos.add(chaveItem);
      lista.push({
        url,
        item: item ?? "",
        titulo: String(o["title"] ?? "")
          .replace(/\s*\|\s*Mercado Livre.*$/i, "")
          .slice(0, 200),
        preco: precoDe(o),
        imagem: typeof o["thumbnail"] === "string" ? (o["thumbnail"] as string) : null,
      });
      if (lista.length >= 8) break;
    }
    trilha.push(`google 200 anuncios=${lista.length}`);
    if (cache.size > 300) cache.clear();
    cache.set(q, { em: Date.now(), lista });
    return lista;
  } catch (e) {
    trilha.push(`google erro ${String((e as Error)?.message ?? e).slice(0, 80)}`);
    return [];
  }
}
