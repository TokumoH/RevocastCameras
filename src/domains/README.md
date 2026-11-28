# src/domains

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | DIR-src-domains |
| Título | `domains` |
| Tipo | código · domínios (DDD) |
| Data | 2026-11-26 |
| Usuário responsável | TokumoH |
| Status | em construção |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- src/domains/README.md` |
| Arquivos | `README.md`, `arquitetura.test.ts`, `acesso/`, `preparacao/`, `aovivo/`, `obs/`, `captura/`, `canal/` |

## Propósito

Guarda os domínios do RevoCast Câmeras (DDD): regras de negócio puras e as **portas** (interfaces) pelas quais cada domínio fala com o mundo de fora. Nada aqui conhece React, Supabase, `src/shared/` ou `src/app/`; quem implementa as portas são os adaptadores de `src/shared/infra/`, e quem os liga às telas é a composição em `src/app/`.

## Origem

Criado na Tarefa 1 da etapa E1 ([PLA-002](../../docs/planos/2026-11-26-e1-entrada-e-membros.md)), que faz nascer o primeiro domínio, `acesso/`. O segundo, `preparacao/`, nasce na Tarefa 1 da E2 ([PLA-003](../../docs/planos/2026-11-26-e2-preparar-episodio.md), decisão D1). O terceiro, `aovivo/`, nasce na Tarefa 1 da E3 ([PLA-004](../../docs/planos/2026-11-27-e3-ao-vivo-por-toque.md), decisão D1), que também põe o pareamento de dispositivos em `acesso/`. O quarto, `obs/` (Integração OBS), nasce na Tarefa 5 da E3 (decisão D1), junto do serviço do palco em `aovivo/palco.ts`. O quinto, `captura/` (sinais do vídeo, portas da câmera e da conexão, emissor e receptor), nasce na Tarefa 1 da E4 ([PLA-005](../../docs/planos/2026-11-27-e4-celular-como-camera.md), decisão D1; [VER-049](../../docs/verificacoes/2026-11-27-049-e4-dominio-captura.md)). O núcleo `canal/` (tipos de canal comuns, hoje `EstadoDoCanal`) nasce na Tarefa 1 da E5 ([PLA-006](../../docs/planos/2026-11-28-e5-gestos.md), decisão D1; [VER-058](../../docs/verificacoes/2026-11-28-058-e5-dominio-gestos.md)), que também põe os gestos em `captura/`. A pasta já estava prevista no [DES-001](../../docs/desenho/2026-11-16-revocast-cameras-desenho.md) (§6) e no [PLA-001](../../docs/planos/2026-11-17-e0-fundacao.md) ("novos domínios entram em `src/domains/<domínio>/`").

## Organização

- Uma subpasta por domínio (`acesso/` desde a E1; `preparacao/` desde a E2, com mídias, sons, cenas, gestos, episódios e avisos; o pareamento entra em `acesso/` na E3, como no DES-001 §6.1; `aovivo/` desde a E3, com mensagens validadas dos canais, comandos, estado no ar, registro, portas e o serviço do palco; `obs/` desde a E3, com as portas do OBS, a versão mínima e o executor; `captura/` desde a E4, com os sinais do vídeo validados, as portas da câmera, da conexão WebRTC e da tela ligada, e as máquinas do emissor e do receptor, e, desde a E5, os gestos, o confirmador e o laço do reconhecimento; `canal/` desde a E5, o núcleo comum dos tipos de canal, que não é domínio de negócio e não importa nenhum outro), cada uma com o seu `README.md`.
- Um domínio pode importar **tipos** de outro (`aovivo/` usa `Dispositivo` de `acesso/` e `Cena`, `Som`, `Aviso`, `Episodio` e `AcaoDoGesto` de `preparacao/`); `obs/` usa `AcaoNoObs`, `SituacaoDoObs`, os tipos de resultado e `ExecutorDeAcoes` de `aovivo/`; as setas vão de Integração OBS para Ao vivo e de Ao vivo para Acesso e Preparação (`aovivo/` não importa `obs/`, e nenhum de Acesso e Preparação importa os dois); na E4, `captura/` importava de `aovivo/` só o tipo `EstadoDoCanal`; **desde a E5, a regra é: `captura/` não importa `aovivo/` (nem tipo), `canal/` não importa nenhum domínio, e `aovivo/` pode importar de `captura/` e de `canal/`** (`aovivo/mensagens.ts` usa `lerSituacaoDoVideo` e `lerSituacaoDosGestos`, a presença de `camera` e `obs_camera` com a situação do vídeo e dos gestos; `aovivo/portas.ts` reexporta `EstadoDoCanal`), testada em `arquitetura.test.ts`; as regras de import de fora continuam valendo para todos.
- Dentro do domínio: um arquivo por conceito ou agregado (`papeis.ts`, `email.ts`, `midia.ts`, `cenas.ts`, …), um arquivo de portas (`portas.ts`) e os serviços de domínio (`resolverAcesso.ts`, `biblioteca.ts`), cada um com o `.test.ts` ao lado.
- `arquitetura.test.ts`, na raiz da pasta, vale para **todos** os domínios: lê o texto de cada arquivo `.ts`, `.tsx`, `.mts`, `.cts`, `.js` ou `.jsx` (menos os `.test.*`) e recusa import de `react`, `@supabase/*`, `shared/` ou `app/` e, desde a E4 (`dominio-sem-navegador`), qualquer citação de `RTC*`, `navigator`, `window`, `document`, `globalThis`, `MediaStream*`, `getUserMedia`, `wakeLock`, `setTimeout`, `setInterval` ou `clear*` fora de comentário (o domínio só usa o `agendar` injetado) e, desde a E5, `Worker`, `ImageBitmap`, `createImageBitmap`, `OffscreenCanvas`, `crypto` e `performance`; desde a E5, também as setas entre domínios (`captura-nao-importa-aovivo`, `canal-nao-importa-dominio`).

## Por que esta organização

O domínio é a parte que muda menos e que mais precisa de prova: deixá-lo sem dependência de biblioteca permite testá-lo com objetos simples, sem jsdom nem cliente Supabase, e trocar a infraestrutura sem mexer na regra. As portas no domínio e os adaptadores fora (GRASP Pure Fabrication) mantêm a seta de dependência apontando para dentro. O teste de arquitetura transforma essa regra em falha de teste, em vez de depender de revisão.

## Por que não outras organizações

| Opção | Motivo de descarte |
|---|---|
| Regras dentro das telas (`src/app/telas`) | Mistura decisão de acesso com apresentação; só testável com jsdom; repete regra entre telas |
| Regras em `src/shared/` | `shared/` é reuso técnico (estilos, componentes, infraestrutura); misturaria negócio e biblioteca |
| Portas em `src/shared/infra/` junto dos adaptadores | O domínio passaria a importar a infraestrutura, invertendo a dependência que o DDD pede |
| Regra de import só por convenção, sem teste | Um import de Supabase no domínio passaria em revisão sem ninguém notar |

## Onde

| Arquivo ou subdiretório | O que contém |
|---|---|
| [`README.md`](README.md) | Este arquivo |
| [`arquitetura.test.ts`](arquitetura.test.ts) | 9 testes: o glob acha os arquivos; nenhum arquivo de domínio importa React, Supabase, `shared/` ou `app/`; o detector reconhece as formas de import proibidas; desde a E4, `dominio-sem-navegador` (nenhuma API do navegador fora de comentário, inclusive nos arquivos novos da E5) e o detector dessas APIs; desde a E5, `captura-nao-importa-aovivo`, `canal-nao-importa-dominio`, o detector dessas duas setas e o detector das APIs do navegador da E5 (`Worker`, `ImageBitmap`, `createImageBitmap`, `OffscreenCanvas`, `crypto`, `performance`) |
| [`acesso/`](acesso/) | Domínio Acesso: papéis, e-mail, lista de acesso, estados da sessão, retorno do login, portas e `resolverAcesso`; desde a E3, dispositivos e pareamento (`dispositivos.ts`, `portasDeDispositivo.ts`, `resolverDispositivo`) |
| [`canal/`](canal/) | Núcleo comum dos tipos de canal (E5): `EstadoDoCanal`, sem nenhum import; fecha o ciclo de tipos `aovivo` ↔ `captura` |
| [`captura/`](captura/) | Domínio Captura (E4): sinais do vídeo validados (`lerSinalDaCamera`, `lerSinalDaObs`, `conferirSdp`), tópico de vídeo da sessão, situação do vídeo, esperas, as portas do canal de vídeo, da conexão WebRTC, da câmera e da tela ligada (tipos opacos), e as máquinas do emissor (`/camera`) e do receptor (`/obs/camera`); desde a E5, os gestos (constantes, tópico, leitores, situação), o confirmador de 1 s e 3 s e o laço do reconhecimento com as portas do reconhecedor e dos quadros |
| [`aovivo/`](aovivo/) | Domínio Ao vivo: mensagens dos canais `estudio` e `:controle` validadas no recebimento, `Comando`, `EstadoNoAr`, `Revogados`, resolução do comando em ação do OBS, linha do registro, as portas dos canais, dos repositórios do ao vivo e do palco e do executor, e o serviço do palco (`palco.ts`; desde a E5, [VER-059](../../docs/verificacoes/2026-11-28-059-e5-palco-com-gestos.md), executa gestos, e o estado no ar leva o interruptor e a origem) |
| [`obs/`](obs/) | Domínio Integração OBS (camada anticorrupção): portas `ObsNoNavegador` e `ObsWebsocket`, versão mínima do OBS (30.2.0), o executor das ações (`criarExecutorObs`, o `ExecutorDeAcoes` do palco) e, desde o VER-053, a guarda da saída (`saida.ts`, usada pelo palco e pelo `/obs/camera`) |
| [`preparacao/`](preparacao/) | Domínio Preparação: tipos aceitos pelos bytes, limites de 50 MB e 1 GB, caminho no Storage, cenas, mapa de gestos, episódios e avisos, mídia em uso, portas e o serviço da Biblioteca (`enviarMidia`, `excluirMidia`) |

## Lógica

```mermaid
flowchart RL
    I["shared/infra (adaptadores)"] -- implementa --> P["domains/*/portas.ts"]
    A["app/ (composição e telas)"] -- usa --> D["domains/* (regras e serviços)"]
    A -- cria --> I
    D --> P
```

1. O domínio declara o que precisa (portas) e decide (regras e serviços), sem importar nada de fora.
2. `shared/infra` implementa as portas com o Supabase (Acesso: E1, Tarefa 3; Preparação: E2, Tarefa 4; dispositivos e Ao vivo: E3, Tarefa 4; `window.obsstudio` e obs-websocket da Integração OBS: E3, Tarefa 5; canal de vídeo, `RTCPeerConnection`, câmera e Wake Lock da Captura: E4, Tarefa 3).
3. `app/` cria os adaptadores e entrega ao domínio (composição), e mostra o resultado nas telas.
4. `arquitetura.test.ts` roda no `npm test` e falha se um arquivo de domínio importar React, Supabase, `shared/` ou `app/`, ou citar uma API do navegador fora de comentário.

## Exemplo

Para saber quem pode abrir `/painel`: `acesso/papeis.ts`, função `podeAbrir('painel', papel)`. Para saber se um arquivo pode entrar na Biblioteca: `preparacao/midia.ts`, função `conferirArquivo`. Para saber se uma mensagem do canal pode ter efeito: `aovivo/mensagens.ts`, `lerComando` e os outros leitores. Para saber que nível de controle do OBS cada ação exige: a tabela da seção "Lógica" de `obs/README.md`. Para saber quando a câmera oferece de novo depois de uma falha: `captura/sinais.ts`, `esperaDaTentativa`, e a seção "Lógica" de `captura/README.md`. Para saber quando um gesto vira gesto confirmado: `captura/confirmador.ts` e a linha do tempo da seção "Lógica" de `captura/README.md`. Para criar um domínio novo: `src/domains/<dominio>/` com `README.md` (11 seções), as regras e as portas; o teste de arquitetura passa a cobri-lo sem configuração.

## Verificação

- `npx vitest run src/domains`: 28 arquivos, 882 testes desde o [VER-073](../../docs/verificacoes/2026-11-28-073-e6-adaptadores-do-registro.md) (`aovivo/registro.test.ts` +14, `aovivo/palco.test.ts` +1, `obs/executor.test.ts` +7); 860 testes desde o [VER-072](../../docs/verificacoes/2026-11-28-072-e6-dominio-do-checklist.md) (`aovivo/`: `checklist.test.ts` novo, 48; `mensagens.test.ts` +26); 27 arquivos, 786 testes desde o [VER-071](../../docs/verificacoes/2026-11-28-071-e6-dominio-do-registro.md) (`aovivo/`: `registro.test.ts` novo, 51; `comandos.test.ts` +1; `palco.test.ts` +11; 723 contados no commit anterior, `244b419`: a diferença de 10 para o 713 abaixo não tinha sido anotada nesta linha); 26 arquivos, 713 testes desde a rodada 2 do VER-059 (`aovivo/`: `comandos.test.ts` +10, `mensagens.test.ts` +18, `palco.test.ts` +20; 712 na rodada 1, 705 antes dela); 26 arquivos, 665 testes desde o VER-058 (E5: `captura/` soma 3 arquivos e 138, `aovivo/mensagens.test.ts` 10 (`presenca-com-gestos`) e `arquitetura.test.ts` 4); 23 arquivos, 513 testes desde o VER-056 (5 da `captura`: o `pronto` de outro par e o `perderPar`); 508 desde o VER-053 (`obs/saida.test.ts`, 19: a guarda da saída movida do palco); 22 arquivos e 489 no commit do VER-052 (o README dizia 485 desde a E4, sem as 4 do `sem_video_direto` da rodada 1 do VER-052); 485 desde a E4 (322 antes dela, contados no commit do VER-048: os 307 da E3 mais os que os VER-040 a VER-047 somaram em `aovivo/`; na E4, `captura/` soma 3 arquivos e 154, `aovivo/mensagens.test.ts` 7 (`presenca-com-video`) e `arquitetura.test.ts` 2) (7 arquivos e 46 testes até a E1; `preparacao/` soma 6 arquivos e 66 testes; na E3, `acesso/dispositivos.test.ts` soma 52, `aovivo/` 3 arquivos e 126 (`palco.test.ts`, 21, desde a Tarefa 5) e `obs/` 2 arquivos e 17).
- Sabotagem do teste de arquitetura: `import type { SupabaseClient } from '@supabase/supabase-js'` em `acesso/portas.ts` → o teste falha citando `./acesso/portas.ts` (VER-015); o mesmo import em `preparacao/portas.ts` derruba o teste (VER-024), em `aovivo/portas.ts` também (VER-035), e em `obs/portas.ts` também (VER-039, com a leitura `?raw` sabotada em memória). `window.setTimeout` em `captura/emissor.ts`, `globalThis.setTimeout` no emissor e `setTimeout` solto no receptor derrubam `dominio-sem-navegador` (VER-049, numa cópia do repositório). `captura/portas.ts` importando `EstadoDoCanal` de `../aovivo/portas` derruba `captura-nao-importa-aovivo`, e um import de `../preparacao/gestos` em `canal/estados.ts` derruba `canal-nao-importa-dominio` (VER-058, numa cópia do repositório).
- Links relativos, "Onde", campo "Arquivos" e README do subdiretório conferidos por `npm run check-docs`.

## Riscos

- O teste de arquitetura lê o texto dos arquivos com expressões regulares: um import montado de forma exótica (por exemplo, o caminho numa variável) escaparia; nenhum arquivo de domínio faz isso hoje.
- O glob lê `./**/*.{ts,tsx,mts,cts,js,jsx}` e pula os `.test.*`; outra extensão de código (por exemplo `.mjs`) ficaria de fora. Conferido: um `.tsx`, um `.mts` e um `.js` com `import { useState } from 'react'` em `acesso/` derrubam o teste; um `.test.tsx` com o mesmo import é pulado.
- `dominio-sem-navegador` também lê texto: tira os comentários por expressão regular (um `//` depois de `:` ou `\`, como numa URL, não é tratado como comentário) e procura os nomes como palavra; uma API alcançada por um nome montado (`self['nav' + 'igator']`) escaparia (desde a rodada 1 da revisão do VER-049, `globalThis` e os relógios do ambiente também são recusados). `captura/falsos.ts` não é teste pelo nome e passa pelas duas regras (só serve aos testes).
