import { ACERVO_HORAS, termoDoAcervo } from "@/lib/acervo";
import { CATEGORIAS } from "@/lib/amigo-secreto-parser-local";
import { META_POR_VITRINE } from "@/lib/amigo-secreto-tipos";
import { ultimoErroMl } from "@/lib/ml-api";
import { PRECO_ROBO_HORAS } from "@/lib/precos-robo";

/* CONTINUOUS STOCK AUDIT (Weslei, 09/12, permanent order: "audite e
   continuamente inclua produtos para nunca ficar refem"). The site must
   never depend on a single source again, so this audit measures, per
   category and per source, what is fresh, what is thin, what stopped, and
   which source stopped delivering — and the garimpo queue is picked from
   it (thinnest term first). No LLM, no vision model: counts from the
   tables the site already keeps, so it costs no quota and runs in seconds.

   Sources and how each is measured:
   - api: listings the guided search read (acervo_ofertas, origem "api").
     The API's own last error (ml-api, in-process) is the direct signal:
     a recent 403 on a catalog path means the app policy is refusing
     again, even before the fresh rows run out.
   - extensao: prices the extension read from the store's own pages
     (precos_robo) and cards it stored (acervo_ofertas, origem "extensao").
   - catalogo: buy-box prices the server read from /products/{id}
     (precos_robo + acervo_ofertas, origem "catalogo") and the best-seller
     index (em_alta_catalogo) itself.
   - hub: recommendations the hub collector registered (hub_recomendados).
   - desconhecida: rows written before the origem column exists (migration
     20261209230000). The audit reads origem only when the column is
     there; until the migration is applied, the per-source split reports
     "sem_dados" and the totals still show. */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type OrigemOferta = "api" | "extensao" | "catalogo" | "hub" | "desconhecida";
export type EstadoFonte = "entregando" | "parada" | "sem_dados";
export type EstadoTermo = "nunca_lido" | "parado" | "fino" | "ok";

export type SaudeFonte = {
  fonte: OrigemOferta;
  /** Fresh deliveries in the window (12 h for offers, 24 h for the hub). */
  frescos: number;
  ultima_entrega: string | null;
  estado: EstadoFonte;
  detalhe: string;
};

export type TermoAuditoria = {
  termo: string;
  categoria: string;
  frescos: number;
  lido_em: string | null;
  estado: EstadoTermo;
};

export type CategoriaAuditoria = {
  id: string;
  termos: number;
  frescos: number;
  finos: number;
  parados: number;
  nunca_lidos: number;
};

/** Best-seller index leaves (categoria_ml), freshest first. */
export type FolhaAuditoria = { folha: string; categoria: string; frescos: number; total: number };

export type AuditoriaEstoque = {
  gerado_em: string;
  acervo: { frescos: number };
  fila: { ativas: number; finalizadas: number };
  fontes: SaudeFonte[];
  categorias: CategoriaAuditoria[];
  folhas: FolhaAuditoria[];
  termos_finos: TermoAuditoria[];
  termos_parados: TermoAuditoria[];
  em_alta: { total: number; frescos: number; ultima_atualizacao: string | null };
  hub: { total_lido_24h: number; ultima_coleta: string | null };
  api: { ultimo_erro: { status: number; caminho: string; quando: string } | null };
};

/** A term with fewer fresh offers than one showcase needs is thin. */
export const FINO_MAX = META_POR_VITRINE;
/** A term not read for a day is stalled (the 3-min tick should reach it). */
export const PARADO_MS = 24 * 3600_000;
/** The API is "refusing again" while its last 403 is this recent. */
export const ERRO_API_RECENTE_MS = 30 * 60_000;

const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Showcase category of a garimpo term, with the parser's own keywords. */
export function categoriaDoTermo(termo: string): string {
  const t = normalizar(termo);
  for (const c of CATEGORIAS) if (c.chaves.test(t)) return c.id;
  return "outros";
}

export function estadoDoTermo(frescos: number, lidoEm: string | null, agora = Date.now()): EstadoTermo {
  if (!lidoEm) return "nunca_lido";
  if (agora - Date.parse(lidoEm) > PARADO_MS) return "parado";
  if (frescos < FINO_MAX) return "fino";
  return "ok";
}

/** Source health from what it delivered, plus the API's last error.
    Unknown origin wins over the 403 signal: without origin discrimination
    the audit cannot blame the API for unattributed rows, it can only say
    it does not know yet (apply migration 20261209230000). */
export function estadoDaFonte(
  frescos: number,
  opcoes: { origemConhecida: boolean; erro403Recente: boolean },
): { estado: EstadoFonte; detalhe: string } {
  if (!opcoes.origemConhecida)
    return { estado: "sem_dados", detalhe: "origem ainda não discriminada (aplicar a migration 20261209230000)" };
  if (opcoes.erro403Recente)
    return { estado: "parada", detalhe: "a API recusou (403) nos últimos 30 min" };
  if (frescos > 0) return { estado: "entregando", detalhe: `${frescos} entregas frescas` };
  return { estado: "parada", detalhe: "nenhuma entrega fresca na janela" };
}

type LinhaAcervoFresco = {
  produto?: string | null;
  termos?: string[] | null;
  origem?: string | null;
  atualizado_em?: string | null;
};

/* Fresh acervo rows; tries with origem first, without it when the column
   does not exist yet (migration not applied). Never throws. */
async function lerAcervoFresco(db: Db, desde: string): Promise<LinhaAcervoFresco[]> {
  for (const colunas of ["produto,termos,origem,atualizado_em", "produto,termos,atualizado_em"]) {
    try {
      const { data, error } = await db
        .from("acervo_ofertas")
        .select(colunas)
        .gte("atualizado_em", desde)
        .limit(5000);
      if (error) continue;
      return (data ?? []) as LinhaAcervoFresco[];
    } catch {
      /* column missing: retry without it */
    }
  }
  return [];
}

async function lerPrecosFrescos(
  db: Db,
  desde: string,
): Promise<Array<{ produto?: string | null; origem?: string | null; lido_em?: string | null }>> {
  for (const colunas of ["produto,origem,lido_em", "produto,lido_em"]) {
    try {
      const { data, error } = await db
        .from("precos_robo")
        .select(colunas)
        .gte("lido_em", desde)
        .limit(5000);
      if (error) continue;
      return (data ?? []) as Array<{ produto?: string | null; origem?: string | null; lido_em?: string | null }>;
    } catch {
      /* column missing: retry without it */
    }
  }
  return [];
}

export async function auditarEstoque(db: Db, agoraMs = Date.now()): Promise<AuditoriaEstoque> {
  const agora = new Date(agoraMs).toISOString();
  const desdeAcervo = new Date(agoraMs - ACERVO_HORAS * 3600_000).toISOString();
  const desdePrecos = new Date(agoraMs - PRECO_ROBO_HORAS * 3600_000).toISOString();
  const desdeEmAlta = new Date(agoraMs - 72 * 3600_000).toISOString();
  const desdeHub = new Date(agoraMs - 24 * 3600_000).toISOString();

  const fila = { ativas: 0, finalizadas: 0 };
  const termosFila: Array<{ termo: string; lido_em: string | null; fim: boolean }> = [];
  try {
    /* 18/12: the queue passed 1,000 rows; an unordered first page made
       active/finished counts and category coverage silently wrong. Read
       every page in a stable order. */
    for (let inicio = 0; ; inicio += 1000) {
      const { data, error } = await db
        .from("acervo_garimpo")
        .select("termo,lido_em,fim")
        .order("chave", { ascending: true })
        .range(inicio, inicio + 999);
      if (error) throw error;
      const pagina = (data ?? []) as typeof termosFila;
      for (const r of pagina) {
        if (r.fim) fila.finalizadas += 1;
        else {
          fila.ativas += 1;
          termosFila.push(r);
        }
      }
      if (pagina.length < 1000) break;
    }
  } catch {
    /* the queue read never breaks the audit */
  }

  const acervo = await lerAcervoFresco(db, desdeAcervo);
  const precos = await lerPrecosFrescos(db, desdePrecos);
  const origemConhecida = acervo.some((l) => l.origem != null) || precos.some((l) => l.origem != null);

  /* Fresh offers per (normalized) term, and per origin. */
  const porTermo = new Map<string, number>();
  const porOrigem = new Map<string, { n: number; ultima: string | null }>();
  const marcarOrigem = (origem: string | null | undefined, em: string | null | undefined) => {
    const o = (origem ?? "desconhecida") as OrigemOferta;
    const atual = porOrigem.get(o) ?? { n: 0, ultima: null };
    atual.n += 1;
    if (em && (!atual.ultima || em > atual.ultima)) atual.ultima = em;
    porOrigem.set(o, atual);
  };
  for (const l of acervo) {
    for (const t of l.termos ?? []) porTermo.set(t, (porTermo.get(t) ?? 0) + 1);
    marcarOrigem(l.origem, l.atualizado_em);
  }
  const precosPorOrigem = new Map<string, { n: number; ultima: string | null }>();
  for (const l of precos) {
    const o = (l.origem ?? "desconhecida") as OrigemOferta;
    const atual = precosPorOrigem.get(o) ?? { n: 0, ultima: null };
    atual.n += 1;
    if (l.lido_em && (!atual.ultima || l.lido_em > atual.ultima)) atual.ultima = l.lido_em;
    precosPorOrigem.set(o, atual);
  }

  /* Best-seller index: total, fresh, per site category and per leaf. */
  let emAltaTotal = 0;
  try {
    const { count } = await db.from("em_alta_catalogo").select("produto", { count: "exact", head: true });
    emAltaTotal = typeof count === "number" ? count : 0;
  } catch {
    /* count unavailable: the breakdown below still reports */
  }
  const folhas = new Map<string, { categoria: string; frescos: number; total: number }>();
  let emAltaFrescos = 0;
  let emAltaUltima: string | null = null;
  try {
    const { data } = await db
      .from("em_alta_catalogo")
      .select("categoria_site,categoria_ml,atualizado_em")
      .order("atualizado_em", { ascending: false })
      .limit(15000);
    for (const r of (data ?? []) as Array<{ categoria_site?: string | null; categoria_ml?: string | null; atualizado_em?: string | null }>) {
      const folha = String(r.categoria_ml ?? "");
      const f = folhas.get(folha) ?? { categoria: String(r.categoria_site ?? "outros"), frescos: 0, total: 0 };
      f.total += 1;
      if (r.atualizado_em && r.atualizado_em >= desdeEmAlta) {
        f.frescos += 1;
        emAltaFrescos += 1;
      }
      if (r.atualizado_em && (!emAltaUltima || r.atualizado_em > emAltaUltima)) emAltaUltima = r.atualizado_em;
      folhas.set(folha, f);
    }
  } catch {
    /* index unreadable: reported as zero below */
  }

  /* Hub intake in the last day. */
  let hubTotal24h = 0;
  let hubUltima: string | null = null;
  try {
    const { data } = await db
      .from("hub_recomendados")
      .select("lido_em")
      .order("lido_em", { ascending: false })
      .limit(500);
    for (const r of (data ?? []) as Array<{ lido_em?: string | null }>) {
      if (r.lido_em && r.lido_em >= desdeHub) hubTotal24h += 1;
      if (r.lido_em && (!hubUltima || r.lido_em > hubUltima)) hubUltima = r.lido_em;
    }
  } catch {
    /* hub unreadable: reported as zero below */
  }

  /* Per-term and per-category audit. */
  const termos: TermoAuditoria[] = termosFila.map((t) => {
    const n = termoDoAcervo(t.termo);
    const frescos = porTermo.get(n) ?? 0;
    return {
      termo: t.termo,
      categoria: categoriaDoTermo(t.termo),
      frescos,
      lido_em: t.lido_em ?? null,
      estado: estadoDoTermo(frescos, t.lido_em ?? null, agoraMs),
    };
  });
  const categorias = new Map<string, CategoriaAuditoria>();
  for (const t of termos) {
    const c = categorias.get(t.categoria) ?? { id: t.categoria, termos: 0, frescos: 0, finos: 0, parados: 0, nunca_lidos: 0 };
    c.termos += 1;
    c.frescos += t.frescos;
    if (t.estado === "fino") c.finos += 1;
    if (t.estado === "parado") c.parados += 1;
    if (t.estado === "nunca_lido") c.nunca_lidos += 1;
    categorias.set(t.categoria, c);
  }

  /* Sources. The 403 recency is measured against the audit's own clock
     (agoraMs), not the wall clock: a future error (a later run's state, or
     a test's fixed clock) is not "recent" for this audit. */
  const ultimoErro = ultimoErroMl();
  const quandoErro = ultimoErro ? Date.parse(ultimoErro.quando) : NaN;
  const erro403Recente =
    ultimoErro?.status === 403 &&
    Number.isFinite(quandoErro) &&
    quandoErro <= agoraMs &&
    agoraMs - quandoErro < ERRO_API_RECENTE_MS;
  const frescosDe = (o: OrigemOferta) => (porOrigem.get(o)?.n ?? 0) + (precosPorOrigem.get(o)?.n ?? 0);
  const ultimaDe = (o: OrigemOferta) => {
    const a = porOrigem.get(o)?.ultima ?? null;
    const b = precosPorOrigem.get(o)?.ultima ?? null;
    if (a && b) return a > b ? a : b;
    return a ?? b;
  };
  const fontes: SaudeFonte[] = (["api", "extensao", "catalogo", "hub", "desconhecida"] as OrigemOferta[]).map(
    (fonte) => {
      if (fonte === "hub") {
        const s = estadoDaFonte(hubTotal24h, { origemConhecida: true, erro403Recente: false });
        return { fonte, frescos: hubTotal24h, ultima_entrega: hubUltima, estado: s.estado, detalhe: s.detalhe };
      }
      const s = estadoDaFonte(frescosDe(fonte), {
        origemConhecida,
        erro403Recente: fonte === "api" && erro403Recente,
      });
      return { fonte, frescos: frescosDe(fonte), ultima_entrega: ultimaDe(fonte), estado: s.estado, detalhe: s.detalhe };
    },
  );

  const porFrescos = (a: TermoAuditoria, b: TermoAuditoria) =>
    a.frescos - b.frescos || (a.lido_em ?? "").localeCompare(b.lido_em ?? "");
  return {
    gerado_em: agora,
    acervo: { frescos: acervo.length },
    fila,
    fontes,
    categorias: [...categorias.values()].sort((a, b) => a.frescos - b.frescos),
    folhas: [...folhas.entries()]
      .map(([folha, f]) => ({ folha, categoria: f.categoria, frescos: f.frescos, total: f.total }))
      .sort((a, b) => b.frescos - a.frescos || b.total - a.total)
      .slice(0, 20),
    termos_finos: termos
      .filter((t) => t.estado === "fino" || t.estado === "nunca_lido" || t.estado === "parado")
      .sort(porFrescos)
      .slice(0, 30),
    termos_parados: termos
      .filter((t) => t.estado === "parado" || t.estado === "nunca_lido")
      .sort((a, b) => (a.lido_em ?? "").localeCompare(b.lido_em ?? ""))
      .slice(0, 30),
    em_alta: { total: emAltaTotal, frescos: emAltaFrescos, ultima_atualizacao: emAltaUltima },
    hub: { total_lido_24h: hubTotal24h, ultima_coleta: hubUltima },
    api: { ultimo_erro: ultimoErro },
  };
}

/** Thinnest-first pick for the garimpo job: among the candidate terms
    (least recently read first), the one with the fewest fresh offers wins.
    One bounded read; on any failure it keeps the candidates' order, so the
    job never stops for the audit. */
export async function termosMaisFinos(
  db: Db,
  termos: Array<{ termo: string; lido_em: string | null }>,
): Promise<Array<{ termo: string; lido_em: string | null }>> {
  if (!termos.length) return termos;
  try {
    const norm = termos.map((t) => ({ ...t, n: termoDoAcervo(t.termo) }));
    const desde = new Date(Date.now() - ACERVO_HORAS * 3600_000).toISOString();
    const { data } = await db
      .from("acervo_ofertas")
      .select("termos")
      .gte("atualizado_em", desde)
      .overlaps("termos", norm.map((t) => t.n))
      .limit(2000);
    const contagem = new Map<string, number>();
    for (const l of (data ?? []) as Array<{ termos?: string[] | null }>)
      for (const t of l.termos ?? []) contagem.set(t, (contagem.get(t) ?? 0) + 1);
    const dataDe = (s: string | null) => (s ? Date.parse(s) : 0);
    return [...norm]
      .sort((a, b) => (contagem.get(a.n) ?? 0) - (contagem.get(b.n) ?? 0) || dataDe(a.lido_em) - dataDe(b.lido_em))
      .map(({ termo, lido_em }) => ({ termo, lido_em }));
  } catch {
    return termos;
  }
}
