import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { BannerConsentimento } from "../components/BannerConsentimento";
import { MedicaoCliques } from "../components/MedicaoCliques";
import { BotoesNavegacao } from "../components/BotoesNavegacao";
import { CabecalhoSite } from "../components/CabecalhoSite";
import { NavegacaoInferiorMobile } from "../components/NavegacaoInferiorMobile";
import {
  GoogleConsentimento,
  SCRIPT_CONSENTIMENTO_PADRAO,
} from "../components/GoogleConsentimento";
import { ADSENSE_ATIVO, ADSENSE_CLIENTE } from "../components/Anuncio";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { ehLinkDeCompra } from "../lib/afiliado";
import { ouvirComprasDoVisitante } from "../lib/perfil-visitante";
import { instalarArrastarTrilhos } from "../lib/arrastar-trilho";
import { instalarFotoReserva } from "../lib/foto-reserva";
import { desligarRestauracaoDoNavegador, irParaTopo } from "../lib/rolagem";
import { BarraLateral } from "../components/MenuLateral";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          O endereço que você procura não existe ou foi movido.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

function PendingComponent() {
  /* 10/12 (navegação SPA): sem isto o roteador mantém a página anterior
     renderizada enquanto os loaders da nova rota estão pendentes — na
     verificação ao vivo, ir de Planejadores para Meus preços (e voltar ao
     índice /categorias) deixava o conteúdo antigo na tela até recarregar.
     Com o componente, uma navegação lenta mostra "Carregando…" em vez do
     conteúdo de outra página. */
  return (
    <div
      className="flex min-h-[60vh] items-center justify-center bg-background px-4"
      role="status"
      aria-label="Carregando página"
    >
      <p className="text-sm text-muted-foreground">Carregando…</p>
    </div>
  );
}

function ErrorComponent({ error, reset }: import("@tanstack/react-router").ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Algo deu errado</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Tivemos um problema ao carregar esta página. Você pode tentar novamente ou voltar ao
          início.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Voltar ao início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      /* Verificação de propriedade do AdSense: meta sem cookie nem script,
         no HTML do servidor (o verificador do Google não consente). */
      ...(ADSENSE_ATIVO ? [{ name: "google-adsense-account", content: ADSENSE_CLIENTE }] : []),
      { title: "Melhor Escolha — compare preços de produtos do Mercado Livre" },
      {
        name: "description",
        content:
          "O mesmo produto em outras lojas dentro do Mercado Livre, do mais barato ao mais caro, com a loja oficial quando houver.",
      },
      {
        property: "og:title",
        content: "Melhor Escolha — compare preços de produtos do Mercado Livre",
      },
      {
        property: "og:description",
        content:
          "O mesmo produto em outras lojas dentro do Mercado Livre, do mais barato ao mais caro, com a loja oficial quando houver.",
      },
      { property: "og:type", content: "website" },
      /* SEO (05/10): imagem, nome e idioma padrão do compartilhamento (cada
         página pode trocar a imagem). */
      { property: "og:site_name", content: "Melhor Escolha" },
      { property: "og:locale", content: "pt_BR" },
      {
        property: "og:image",
        content: "https://melhorescolha.io/video/como-funciona-v4-horizontal.jpg",
      },
      { name: "twitter:card", content: "summary_large_image" },
      /* App instalável (PWA, 05/10): cor da barra e modo tela cheia no celular. */
      { name: "theme-color", content: "#0071e3" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Melhor Escolha" },
      { name: "application-name", content: "Melhor Escolha" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;800&display=swap",
      },
      { rel: "icon", href: "/favicon.ico", sizes: "48x48" },
      { rel: "icon", href: "/favicon.png", type: "image/png", sizes: "32x32" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "manifest", href: "/manifest.json" },
    ],
    scripts: [
      /* Consent Mode v2: tudo negado antes de qualquer script do Google. */
      { children: SCRIPT_CONSENTIMENTO_PADRAO },
      /* Rolagem (09/12): o navegador nunca restaura a posição salva — cada
         abertura começa no topo. Antes da primeira pintura: sem isto, o
         navegador devolve a rolagem antes do React subir. */
      {
        children: "try{history.scrollRestoration='manual'}catch(e){}",
      },
      /* Collapsed sidebar before first paint (no jump on load). */
      {
        children:
          "try{if(localStorage.getItem('menu-recolhido')==='1')document.documentElement.setAttribute('data-menu-recolhido','')}catch(e){}",
      },
      /* Código do AdSense no <head> de todas as páginas (02/11), depois do
         consentimento negado: sem autorização, o Google não grava cookies de
         anúncio. defer (e não async): o React subiria um async para antes do
         consentimento. id "adsense" impede o GoogleConsentimento de baixar de novo. */
      ...(ADSENSE_ATIVO
        ? [
            {
              id: "adsense",
              defer: true,
              src: `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENTE}`,
              crossOrigin: "anonymous" as const,
            },
          ]
        : []),
    ],
  }),

  shellComponent: RootShell,
  component: RootComponent,
  pendingComponent: PendingComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const caminho = useRouterState({ select: (s) => s.location.pathname });
  const ancora = useRouterState({ select: (s) => s.location.hash });
  /* Rolagem (09/12): cada página abre no topo (ou na âncora, quando há
     #...). Só caminho + âncora disparam: ?link= e ?aba= mudam no mesmo
     caminho e cada fluxo cuida da própria rolagem. */
  useEffect(() => {
    desligarRestauracaoDoNavegador();
    irParaTopo(ancora);
  }, [caminho, ancora]);
  /* Cabeçalho único (home-v2, 06/10); telas técnicas ficam sem ele. O /admin
     fica dentro do site desde 07/11 (Weslei). */
  const comCabecalho = !/^\/(login|\.lovable)/.test(caminho);
  /* Perfil local do visitante (27/10): clique de compra num cartão. */
  useEffect(() => ouvirComprasDoVisitante((href) => ehLinkDeCompra(href)), []);
  useEffect(instalarArrastarTrilhos, []);
  useEffect(instalarFotoReserva, []);

  return (
    <QueryClientProvider client={queryClient}>
      {comCabecalho && <CabecalhoSite />}
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      {comCabecalho && <BarraLateral />}
      {comCabecalho ? (
        <div className="pl-[var(--largura-menu)] transition-[padding] duration-200 ease-out motion-reduce:transition-none">
          <Outlet />
        </div>
      ) : (
        <Outlet />
      )}
      {comCabecalho && <NavegacaoInferiorMobile />}
      <BotoesNavegacao />
      <BannerConsentimento />
      <GoogleConsentimento />
      <MedicaoCliques />
    </QueryClientProvider>
  );
}
