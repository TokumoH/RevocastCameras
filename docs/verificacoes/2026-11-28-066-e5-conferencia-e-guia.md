# VER-066 — E5, Tarefa 9: conferência no navegador com o modelo real, guia "Gestos (E5)" e passo do responsável

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-066 |
| Título | E5, Tarefa 9: conferência ponta a ponta no Chromium 153 com o modelo real do MediaPipe num Web Worker de módulo (câmera falsa; Supabase, Realtime e OBS simulados com as quatro funções da migração `gestos`), guia "Gestos (E5)" e decisões D1–D14 oferecidas ao responsável |
| Gravidade | média |
| Tipo | verificação · documentação · segurança |
| Data | 2026-11-28 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | somente documentação (nenhum código de produção muda; a oitava migração, o deploy da E5 e a conferência real no celular e no OBS são passo do responsável, **pendente**) |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-066-e5-conferencia-e-guia.md` |
| Arquivos | `supabase/README.md`, `docs/verificacoes/README.md`, este registro (3 arquivos) |

## Problema

1. **Os gestos da E5 nunca tinham passado por um navegador de verdade.** As Tarefas 1 a 8 ([VER-058](2026-11-28-058-e5-dominio-gestos.md) a [VER-065](2026-11-28-065-e5-gestos-nos-dispositivos.md)) provaram cada peça com falsos: o domínio com relógio falso, o banco em PGlite, os adaptadores e o núcleo do reconhecedor com `Worker`, `fetch`, `crypto.subtle` e o módulo do MediaPipe falsos, e as telas em jsdom. **O modelo real nunca rodou** (restrição do PLA-006: nenhum teste de unidade carrega o WASM nem o modelo). Os Riscos daqueles registros deixaram para cá:
   - o worker de módulo com o `import()` do carregador e o `self.import` guardado (F4), o WASM como `blob:` e o modelo como `modelAssetBuffer` (F5), o delegado GPU no worker e a queda para CPU (F11, D11);
   - o tempo de carga, o tamanho transferido e os ms por quadro com o modelo real (D11);
   - o `<video>` fora do DOM dando quadros que mudam (F13; revisão 1, I7);
   - **nenhuma requisição para fora da origem**, inclusive a telemetria embutida do MediaPipe (F6), bloqueada pela guarda de rede (D9; revisão 1, N11);
   - o caminho inteiro de um gesto: confirmador → `rpc('enviar_gesto')` → `realtime.send` → palco → estado → `/controle` (D2, D6);
   - o interruptor desligando o worker, o "reconhecer no computador", a revogação, a página escondida e o encerramento (D4, D5, D11).
2. **O responsável não tinha roteiro para ligar os gestos.** A oitava migração ([VER-060](2026-11-28-060-e5-banco-gestos.md)) não tinha passo de aplicar, `supabase/README.md` dizia que ele "entra no guia na Tarefa 9", e faltavam a conferência por consulta, a decisão sobre as métricas do MediaPipe (F6), a orientação da Fonte do OBS fora da cena no ar (F18; revisão 1, I9) e o teste no celular.

## Era proposital?

Sim. O [PLA-006](../planos/2026-11-28-e5-gestos.md), "Tarefa 9" (linhas 742–770), deixa para a última tarefa da etapa a conferência no Chromium com o modelo real, o guia e a oferta das decisões, como o PLA-005 fez no [VER-055](2026-11-28-055-e4-conferencia-e-guia.md). Só aqui as rotas, a aba e o palco com gestos existem juntos. A divisão do controlador (registrada no progresso da etapa): o implementador faz os Passos 1, 2 e 5 sem commit; o **Passo 3 (revisão final da etapa, VER-058 a VER-066 juntos) vem como revisão própria do controlador** depois do commit, e o Passo 4 (oferta das decisões) é feito pelo controlador no relato, com a lista abaixo em "Riscos". O Passo 6 é só documentação do passo do responsável.

## Solução

- **Conferência no navegador** (Passo 1), fora do repositório, sobre os scripts da E4 (VER-055) e da E3 (VER-044):
  - `npm run build` com variáveis de mentira só na linha de comando (`VITE_SUPABASE_URL=https://exemplo.revocast.test`, `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_teste`) e `--outDir` na pasta temporária da sessão, 0 erros (`tsc` + `vite build`); `vite preview` dele mesmo;
  - **build de conferência**: uma cópia da fonte, fora do repositório, com quatro ganchos inertes marcados `CONFERÊNCIA` (52 linhas de diferença em 4 arquivos de `src/shared/infra/`), construída com o mesmo `vite build`: (1) `quadrosDeVideo.ts` guarda o resumo de cada quadro (soma simples dos pixels) e o `<video>` dos quadros; (2) `nucleoDoReconhecedor.ts` mede os tempos (busca, SHA-256, `import()`, `createFromOptions` por delegado), guarda o delegado usado e a primeira mensagem de erro do `recognizeForVideo`, e devolve o gesto injetado (`self.__injecao`) **depois** de rodar o modelo real no quadro; (3) `reconhecedor.worker.ts` manda à página, a cada 10 s e depois do `iniciar`, o contador `bloqueios()` da guarda, o delegado e os tempos (mensagem `__conf`); (4) `reconhecedorMediapipe.ts` guarda essas mensagens sem repassá-las. Os nomes com hash do WASM (`BfM4hauK`), do modelo (`B8wJl3wR`) e do `vision_bundle` (`D0PlMZuX`) são os mesmos do build real: só mudam o chunk da página e o do worker;
  - Chromium 153.0.8010.12 do Playwright 1.63 do ambiente, com `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream` e `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.local` (nenhum nome de fora resolve; o `.local` fica para os candidatos mDNS do WebRTC); por contexto, uma rota de recusa para tudo que não é a própria origem, o Supabase falso ou as fontes do Google (respondidas com CSS vazio, como na E3 e na E4);
  - `exemplo.revocast.test` interceptado como na E4 (Auth anônimo falso; PostgREST e `rpc` em memória), mais as **quatro funções da migração `20261128093000_gestos.sql`** com a mesma semântica: `definir_gestos_ligados` (membro; episódio ativo; destinos em ordem, palco primeiro, até 5; mesmo valor não publica; limite só no ligar; aviso `gestos_mudaram` sem valor), `definir_reconhecimento` (só `equipe`/`admin`), `situacao_dos_gestos` (regra de quem reconhece; nulo = celular) e `enviar_gesto` (`42501` sem câmera ou `obs_camera` da sessão atual ou fora de quem reconhece; `55000` sem episódio ou com a câmera revogada; `desligados`; `sem_palco`; **intervalo de 2,5 s** desde o último gesto publicado para o palco; 600 por hora; payload montado pelo falso com `gesto_id`, `dispositivo` e `remetente` da sessão que chamou); `encerrar_ao_vivo` grava `gestos_ligados = false`;
  - WebSocket do Realtime pelo retransmissor Phoenix da E4 ampliado com a **matriz da D2**: `gestos:<auth.uid()>` só recebe, só a própria sessão, `obs_palco`, câmera ou `obs_camera` não revogado, com episódio ativo; **todo `broadcast` e toda presença de cliente em `gestos:*` descartados**;
  - páginas: painel (`equipe`, 1280 px), `/obs/palco` (escuro, `window.obsstudio` falso com cenas e `setCurrentScene`), `/camera` em 320×640, `/obs/camera` (escuro, `window.obsstudio` falso com a transmissão ligada) e `/controle` (`apresentadora`, 320 px, claro e escuro); `page.on('worker')` (criação e `close` reais dos workers), `context.on('request')` e `requestfinished` em todas as páginas (o worker dedicado entra pelo contexto), e um `Worker` observado na página (quadros enviados, leituras, pendentes);
  - o mapa de gestos com ✌️ (`Victory`) → "Próxima cena"; a câmera falsa só mostra o padrão de teste do Chromium (nenhuma mão, nenhuma imagem de pessoa).
- **Guia "Gestos (E5)"** (Passo 2) em `supabase/README.md`, ao lado de "Ao vivo e pareamento (E3)" e "Vídeo da câmera (E4)": os nove passos do responsável (pendências; a oitava migração antes do build; as três consultas; o deploy aceitando o WASM e o modelo, com a licença em `/licencas/`; a decisão das métricas; a Fonte do `/obs/camera` em todas as cenas por referência, escondida, com "Shutdown source when not visible" desmarcado; o celular Android e iPhone com os 7 gestos; reconhecer no computador; nada de dado pessoal) e a tabela da D2 a D5 e da D9. As frases que passaram a ser falsas no mesmo arquivo mudaram ("Propósito", "Onde", passo 1 de "Lógica", passo 4 de "Exemplo", o Risco da oitava migração) e um Risco novo diz o que não foi conferido.

## Por que esta solução

- O ponto novo da E5 é o reconhecimento, e ele **não** é simulado: o WASM e o modelo saem do build, o worker os busca da própria origem, confere os dois SHA-256 com `crypto.subtle`, carrega o pacote por `import()` depois da guarda e cria o `GestureRecognizer` com o modelo real; todo quadro passa pelo `recognizeForVideo` de verdade. Só a **saída** do reconhecedor é trocada, por até 4 s e só até a `rpc` sair, para o gesto (a câmera falsa não mostra mão), e daí em diante tudo é o caminho de produção: confirmador, `rpc`, retransmissor, palco, estado, `/controle`.
- Os ganchos do build de conferência só **observam** (resumo, contador, tempos) ou trocam a saída numa janela pedida pelo script; fora dela, o gancho do núcleo devolve a leitura real. O build real foi gerado e serve de referência (mesmos arquivos grandes).
- A rajada usa a `rpc` direta com o token da câmera para o segundo e o terceiro gesto: o confirmador do aparelho já não manda um segundo gesto antes de 3 s (a asserção do script sobre isso **não discrimina** neste ambiente: o gesto é segurado de novo por cerca de 1,4 s e, com o A2, nenhuma confirmação aqui levou menos de 1,48 s, então ela passaria mesmo sem o `INTERVALO_MS`; quem prova o intervalo do aparelho são os testes de unidade do confirmador, VER-058), então só a chamada direta prova o intervalo de 2,5 s do **servidor**, que é o que freia um cliente que não coopera. A sabotagem `rpc-intervalo` prova que a asserção pega a falta dele (o palco também tem o intervalo, por isso a asserção olha a resposta da função e a entrega, não só a execução).
- A rede é conferida por três caminhos independentes: o `host-resolver-rules` (nada de fora resolve), a rota de recusa do Playwright (conta o que tentasse sair) e o `context.on('request')`; e o contador da guarda mostra o que o worker tentou e foi barrado **antes** da rede (a telemetria nunca aparece no `request`). A sabotagem `guarda` prova que, sem a guarda, a telemetria chega à rede e a asserção pega.
- O guia segue as convenções dos anteriores e fica em "Lógica", para não criar uma 12.ª seção fora da estrutura dos READMEs (`CLAUDE.md`).

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Desenhar uma mão sintética para o modelo reconhecer | O detector de palma e o de pontos da mão do modelo foram treinados em fotos; um desenho que ele aceite precisaria ser quase uma imagem de mão, e o plano proíbe imagem de pessoa (D14). O plano aceita registrar o reconhecimento da mão real como passo do responsável; registrado assim |
| Trocar o quadro da câmera falsa por um vídeo com uma mão (`--use-file-for-fake-video-capture`) | Seria imagem de pessoa (D14) e um arquivo de vídeo de terceiros |
| Injetar o gesto por `postMessage` falso na página | Pularia o worker e o núcleo; a injeção no núcleo, depois do modelo real, mantém o caminho do worker até a `rpc` |
| Medir os ms por quadro com o delegado CPU (sem WebGL) para chegar perto de 10 quadros/s | Com o WebGL desligado, o CPU **não reconhece nenhum quadro** (achado A1 abaixo); o único caminho que funciona no *headless* é o GPU por software (SwiftShader), que foi o medido |
| Instrumentar o build real em vez de uma cópia | Ganchos no repositório mudariam código de produção; o contrato da tarefa é só documentação |
| Corrigir aqui o achado A1 | Muda código de produção; o contrato manda relatar, e o controlador decide se vira item próprio |
| Playwright como dependência (`npm run check`) | Dependência nova contra a restrição do PLA-006; a conferência é manual, como na E1 a E4 |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`supabase/README.md`](../../supabase/README.md#L18) | 18 | "Propósito": o README também diz como ligar os gestos |
| [`supabase/README.md`](../../supabase/README.md#L53) | 53 | "Onde": a oitava migração é aplicada pelo guia "Gestos (E5)" |
| [`supabase/README.md`](../../supabase/README.md#L68) | 68 | Passo 1 de "Lógica": caminho da E0 à E5, a oitava migração na ordem e quem aplica só a oitava |
| [`supabase/README.md`](../../supabase/README.md#L281-L326) | 281–326 | Seção nova "Gestos (E5)": os nove passos do responsável (migração e consultas nos passos 2 e 3, deploy e licença no 3, métricas no 4, OBS no 5, celular no 6, com o aparelho lento desde a correção 1, computador no 7) e a tabela da D2, D3, D4, D5 e D9 |
| [`supabase/README.md`](../../supabase/README.md#L335) | 335 | Passo 4 de "Exemplo": `20261128093000` no `migration repair` |
| [`supabase/README.md`](../../supabase/README.md#L349) | 349 | Risco da oitava migração: aplicar antes do build da E5, pelo guia |
| [`supabase/README.md`](../../supabase/README.md#L363) | 363 | Risco novo: guia não conferido num projeto real; o que a conferência não mede; o caminho CPU sem WebGL |
| [`docs/verificacoes/README.md`](README.md#L119) | 14, 119 | Campo "Arquivos" e linha do VER-066 em "Onde" (o exemplo continua `067`, o próximo número livre) |
| este registro | — | Novo |

## Lógica

| Passo | Antes | Depois |
|---|---|---|
| Responsável quer ligar os gestos | "o passo de aplicar entra no guia na Tarefa 9" | Nove passos, na ordem: pendências, migração antes do build, três consultas, deploy com o WASM, o modelo e a licença, decisão das métricas, OBS, celular, computador, nada de dado pessoal |
| Saber se a oitava migração entrou certa | Não escrito | Três consultas com o resultado esperado (4 funções; as mesmas duas políticas; `false`) |
| Gesto de ponta a ponta | Provado por partes, com falsos e sem o modelo | Visto no Chromium com o modelo real no worker: 105 asserções (desde a correção 1), 5 sabotagens |

```mermaid
flowchart LR
    CF[câmera falsa<br/>padrão de teste] --> V[/camera: video fora do DOM<br/>256 px, ImageBitmap/]
    V -->|quadro transferido| W[[Web Worker de módulo<br/>guarda de rede, SHA-256,<br/>MediaPipe real, delegado GPU]]
    W -->|gesto, confiança, ms<br/>(injeção: Victory até a rpc)| CO[confirmador<br/>1 s segurado, 3 s de intervalo]
    CO -->|rpc enviar_gesto<br/>p_id, p_gesto| F[(rpc falsa<br/>regra da migração)]
    F -->|realtime.send falso:<br/>gestos:uid do palco| R{{Retransmissor<br/>matriz D2}}
    R --> P[/obs/palco<br/>Próxima cena/]
    P -->|estado no ar<br/>:estado| C[/controle 320 px<br/>Último gesto ✓/]
    W -. telemetria F6 .-x G((guarda: bloqueio<br/>antes da rede))
```

## Exemplo

Modo teste ligado, câmera tocada, gestos desligados (rodada `run5`, com o script definitivo):

1. 5 s depois do toque, **nenhum** worker no `/camera` nem no `/obs/camera`. Toque em "Gestos" no `/controle`: `definir_gestos_ligados(ep, true)` → `true`; três avisos `gestos_mudaram` (palco primeiro, depois o `obs_camera` e a câmera), cada um só com `tipo`, `remetente` e `id`; o palco relê e publica o estado com `gestosLigados: true`; o interruptor do `/controle` e o da aba passam a `aria-checked="true"`; o worker `assets/reconhecedor.worker-<hash>.js` nasce no `/camera` 66 ms depois do toque.
2. Carga com o modelo real: busca do WASM e do modelo em paralelo 532 ms, os dois SHA-256 em 35 ms, `import()` do pacote em 21 ms, `createFromOptions` com GPU em 324 ms: **962 ms** do worker criado ao relato do `iniciar`. Transferido: WASM 14 665 738 bytes (90 ms) e modelo 6 337 038 bytes (506 ms; o `vite preview` comprime o `.task` com gzip, 8 373 440 no disco; o WASM vai sem compressão, conferido com `curl`). Memória do navegador inteiro (RSS somado dos processos do Chromium): 1 066 MB → 1 465 MB (**+399 MB**) com o reconhecedor.
3. ✌️ segurado pela porta (injeção de até 4 s, cortada quando a `rpc` sai): a `rpc` sai 1 544 ms depois, só com `{ p_id, p_gesto }`, resposta `enviado`; publicado em `gestos:<uid do palco>` com `dispositivo` = id da câmera e `remetente` = uid da sessão dela; o palco troca para "Cena Plateia" e grava `registro_acoes` com `origem: 'gesto'`, `dispositivo_id` e sem `membro_id`; o `/controle` e a aba mostram "Último gesto: ✌️ Próxima cena ✓"; o toque no `/camera` mostra "Último gesto: ✌️ (há N s) · enviado".
4. Rajada: a 2 000 ms do primeiro publicado, a `rpc` direta da câmera dá `intervalo` e nada chega ao palco; o confirmador, com o gesto solto e segurado de novo por 1 399 ms antes dos 3 s, não manda nada; a 3 052 ms, `enviado`, entregue e executado.
5. Telemetria: o contador `bloqueios()` ficou em 0 até 59 s depois do pronto, foi a **1 aos 69 s** e ficou em 1 até os 180 s: o registrador do MediaPipe tentou uma vez, foi barrado pela guarda antes da rede e parou.

## Verificação

**Build** (fora do repositório; o `dist/` do repositório não foi tocado): `VITE_SUPABASE_URL=https://exemplo.revocast.test VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_teste npm run build -- --outDir <scratch>/t9/dist --emptyOutDir`, 0 erros (o aviso de pedaço acima de 500 kB é o de antes). O build de conferência e os dois sabotados saem de cópias da fonte com `vite build` direto (o `tsc --noEmit` da cópia de conferência também passa, 0 erros).

**Conferência no navegador** (script `conferir.cjs` na pasta temporária da sessão). Ordem: pareamento das cinco páginas e modo teste → interruptor → modelo real → quadros → matriz D2 → gesto e rajada → 3 min de rede → onde reconhecer → página escondida → revogação e novo pareamento → iniciar e encerrar o ao vivo → `/obs/camera` e console → 320 px.

| Grupo (item do Passo 1) | O que foi conferido | Resultado |
|---|---|---|
| 1 páginas | painel `equipe`; `/obs/palco`, `/camera` e `/obs/camera` pareados pelos links da aba; `/obs/palco` e `/obs/camera` sem nada visível; `/controle` sem episódio e, no modo teste, com o selo TESTE, o título, o estado do palco em `:estado` e o interruptor desligado pelo estado; o palco no próprio `gestos:<uid>` | 11/11 |
| 2 interruptor | câmera tocada com vídeo no `/obs/camera`; a câmera no próprio `gestos:<uid>` e consultando `situacao_dos_gestos()`; desligado: nenhum worker em 5 s (nem no `/obs/camera`); ligado: `definir_gestos_ligados` → `true`, aviso sem valor, palco primeiro, 3 destinos; estado com `gestosLigados: true` no `/controle` e na aba; worker de módulo da própria origem no `/camera`, nenhum no `/obs/camera` (nulo = celular) | 13/13 |
| 3 modelo real | `createFromOptions` com o modelo real; delegado GPU (WebGL do *headless*, SwiftShader); os dois SHA-256 conferidos no worker antes do MediaPipe; WASM e modelo buscados de `assets/` da própria origem | 4/4 |
| 4 quadros | média acima de 120 ms → o laço reduz para 5 quadros/s e a presença diz 5 (D11); **no máximo 1 quadro pendente** (não enfileira); o modelo responde a todo quadro; **resumos diferentes em 9 de 10 quadros seguidos** (nas seis rodadas) (F13, I7); o `<video>` dos quadros fora do DOM; com `pause()` forçado (e o `play()` recusado), **nenhum quadro em 3 s**; com o `play()` de volta, os quadros recomeçam | 7/7 |
| matriz D2 (sonda pelo WebSocket da página; 6 das 8 conferem o retransmissor simulado e só as 2 "o app…" provam algo do app) | câmera: entra no próprio `gestos:<uid>`, `broadcast` e presença nele descartados; `gestos:<uid do palco>`, `episodio:<id>:gestos`, uid em maiúsculas, `:x`, espaço no fim, `gestos:<id do dispositivo>` e `episodio:<id>:video` negados; palco e `obs_camera`: o próprio sim (`broadcast` descartado), o do outro negado; o app nunca envia em `gestos:*`; nada de cliente entregue em `gestos:*`; todo canal privado | 8/8 |
| 6 gesto | ✌️ segurado pela porta → `rpc` só com `{ p_id, p_gesto }`, `enviado`; publicado em `gestos:<uid do palco>` com `dispositivo` e `remetente` do servidor; entregue ao palco; `setCurrentScene("Cena Plateia")`; "Último gesto: ✌️ Próxima cena ✓" no `/controle` e na aba; `registro_acoes` com o dispositivo e sem membro; o toque no `/camera` mostra o último gesto com "enviado" | 9/9 |
| 7 rajada | a 2 s: `intervalo` e nada ao palco; o confirmador não manda um segundo gesto antes de 3 s (asserção que não discrimina aqui, ver "Por que esta solução"); a 3 s: `enviado`, entregue e executado | 4/4 |
| 5 rede | 180 s com o reconhecimento ligado (na `run4` a `run7`, no mesmo worker; na `run3`, o laço foi a `lento` duas vezes, aos 100 e 124 s, e o script o retomou pelo toque, como a D11 manda: ver O1); **nenhuma requisição para fora da origem, com duas exceções declaradas nas páginas**: o Supabase falso (`exemplo.revocast.test`, o backend) e as fontes do Google (`fonts.googleapis.com`, link do `index.html` desde a E1, respondido pela rota com CSS vazio; em produção as páginas buscam as fontes, o que está fora da D9, que é só do worker) — 106 pedidos, nenhum barrado pela rota de recusa; desde a correção 1, **nenhum `fetch`/`xhr` para fora da origem do app sem a marca do `fetch` da página** (o worker não tem a marca: um pedido dele ao Supabase ou às fontes conta como ERR; sabotagem S5); os **arquivos do worker** (WASM, modelo, carregador e o próprio worker) vieram da própria origem; o máximo de bloqueios da telemetria por worker ficou ≤ 1 (afirmado pela asserção; que **houve** uma tentativa, aos 69 s, é medida das notas, não asserção: na S1 a asserção também passa, com 0) | 5/5 |
| 8 onde reconhecer | aba: "Reconhecer gestos" → "no computador" chama `definir_reconhecimento` e avisa `dispositivo_mudou`; o worker do `/camera` é encerrado (evento `close` real); o do `/obs/camera` nasce, carrega o modelo real e reconhece sobre o vídeo recebido, sem desenhar nada; de volta ao celular, o inverso | 9/9 |
| 10 escondida | `visibilitychange` emulado: nenhum quadro em 3 s e o worker encerrado (D11); visível de novo, os quadros recomeçam (worker novo) | 3/3 |
| 9 revogação | câmera revogada com os gestos ligados: "Este dispositivo foi revogado…", worker encerrado, `enviar_gesto` e `situacao_dos_gestos` com o token antigo → `42501`; pareada de novo e tocada: o worker volta | 6/6 |
| 11 encerrar | iniciar o ao vivo não mexe no interruptor (D4); encerrar grava `gestos_ligados = false` e nenhum worker sobra; modo teste com outro rascunho: estado com `gestosLigados: false`, interruptor desligado e nenhum worker | 8/8 |
| 12 obs e console | `/obs/camera` com o OBS falso transmitindo: a tecla `s` não mostra selo, nada na Fonte; nenhum SDP, candidato, token, código, quadro, ponto da mão ou pontuação no console das páginas e do worker; 0 erros de app nas cinco páginas; nenhum pedido fora do previsto | 11/11 |
| 13 320 px | o último gesto de novo na tela; claro e escuro: o interruptor e o "Último gesto" dentro dos 320 px, sem rolagem horizontal, alvo do interruptor com 44 px; desligar no `/controle` encerra o worker do `/camera` | 6/6 |
| limites | nenhuma `rpc` bateu no `54000` | 1/1 |

Total: **104/104** asserções, 0 ERR, em duas rodadas completas seguidas (`run5` e `run6`); na correção 1, com a asserção nova do grupo 5 (o `fetch` do worker sem a marca da página), **105/105** na `run7`, e a sabotagem S5 prova que ela pega o que a de antes deixava passar. Antes delas: `run1`, `run3` e `run4` também deram 104/104 com versões anteriores do script; a `run2` deu 102/104 (o laço foi a `lento` durante a espera de 3 min, O1, e o worker não estava vivo no fim dela nem para o "no computador"; o script passou a registrar o estado da presença e a retomar pelo toque, D11); e as quatro sabotagens da rodada intermediária (`sab2-*`) mostraram que o ✌️ injetado por 2 s às vezes não confirma (A2), e a injeção passou a durar até 4 s, cortada quando a `rpc` sai. As primeiras execuções acusaram falhas **do próprio script**, corrigidas antes da contagem:

- o `host-resolver-rules` sem `EXCLUDE *.local` impedia a resolução dos candidatos mDNS do WebRTC (sem vídeo no `/obs/camera`);
- `--disable-webgl` não desliga o WebGL2 do `OffscreenCanvas` num worker (sonda `sonda-webgl.cjs`: só `--disable-gpu --disable-software-rasterizer` ou `--use-gl=disabled` desligam);
- o novo pareamento da câmera abria `/camera#código` sobre `/camera` (navegação só de fragmento, mesmo documento): o script passou a abrir a partir de `about:blank`;
- o MediaPipe escreve o próprio stderr do WASM no console (`INFO: Created TensorFlow Lite XNNPACK delegate for CPU.` como `console.error`, e linhas `I…`/`W…` de log, uma com a palavra `landmark_projection_calculator`): ruído da biblioteca, separado dos erros do app e do filtro de dados (ver O2);
- a rajada mede os tempos a partir do primeiro gesto publicado, logo em seguida, antes das conferências de tela, que levam segundos.

**Medidas (rodada `run5`; entre parênteses, a faixa das rodadas `run1` a `run6`):**

| Medida | Resultado |
|---|---|
| Download (worker, da própria origem, `vite preview` local) | WASM e modelo em paralelo: 532 ms (532–656); WASM 14 665 738 bytes em 90 ms (90–126); modelo 6 337 038 bytes transferidos (gzip do `vite preview`; 8 373 440 no disco) em 506 ms (506–627). Na Vercel e num 4G, só o responsável (F17, passo 3 do guia) |
| SHA-256 dos dois arquivos no worker | 35 ms (35–38; `crypto.subtle`) |
| `import()` do pacote | 21 ms (19–28) |
| `createFromOptions` | GPU em 324 ms (289–349); total do worker criado ao "pronto": 962 ms (940–1 072) |
| Delegado | **GPU** (WebGL2 do `OffscreenCanvas` no worker, por software: SwiftShader no *headless*) |
| ms por quadro (`recognizeForVideo` no worker, 10 s, 256 px) | **média 347,9 ms, p95 403,1 ms**, 28 leituras (2,8 por segundo); nas seis rodadas, média de 317,7 a 405,4 ms e p95 de 373,1 a 470,7 ms; a presença diz 5 quadros/s e 353 ms (média móvel dos 20 últimos): o "5" é a taxa **alvo** do laço (`QUADROS_REDUZIDOS`), e a taxa **real** foi de 2,4 a 3,1 por segundo, porque o próximo quadro só sai depois da resposta; 0 `sem_leitura`; no máximo 1 pendente. A meta de 10 quadros/s **não é medível aqui** (sem GPU de verdade); a média fica perto de `MS_PARA_PARAR` (400 ms), e em duas das seis rodadas o laço foi a `lento` (O1) |
| Memória | RSS somado de todos os processos do Chromium: 1 066 → 1 465 MB (+399 MB; +377 a +399 nas rodadas) ao carregar o reconhecedor; o `performance.memory` da página não mede o worker (heap próprio) e não mudou (10 000 000 B, valor arredondado do Chromium) |
| Quadros que mudam (F13, I7) | 9 de 10 resumos seguidos diferentes (somas entre 14 526 647 e 15 329 368), nas seis rodadas |
| Telemetria (F6) | 1 bloqueio aos 69 s do pronto (o relato vem a cada 10 s: a tentativa foi entre 59 e 69 s, o intervalo de 60 s do registrador), nenhum outro até 180 s, nas rodadas em que o worker viveu os 180 s; nenhum pedido a hosts de fora |
| Modelo real sobre a câmera falsa | nenhuma pontuação (sem mão no padrão de teste): o reconhecimento de uma mão real fica para o responsável |

**Achados e observações da conferência (não são corrigidos aqui; A1 e A2 vão como item próprio, decisão do controlador na correção 1):**

- **A1 (alta, código de produção): sem WebGL no worker, o delegado CPU carrega mas não reconhece nenhum quadro.** Com `--disable-gpu --disable-software-rasterizer` (`CPU=1 PARAR_NO_4=1`, rodada `cpu1`), a tentativa com GPU falhou (296 ms), a com CPU criou o reconhecedor (205 ms) e **todo** `recognizeForVideo` lançou `TypeError: Cannot read properties of undefined (reading 'activeTexture')` (171 erros em cerca de 17 s, 94 `sem_leitura` em 10 s): o MediaPipe 1.2.3 usa o WebGL para ler um `ImageBitmap` mesmo com o delegado CPU. O laço trata cada falha como "falha só deste quadro" (`null`), então a situação fica "reconhecendo" e nenhum gesto dispara nunca, em silêncio; e a memória do navegador subiu de 1 633 para 1 831 MB em cerca de 20 s, e numa rodada anterior a página da câmera caiu ("Target crashed") depois de cerca de 1 min nesse estado. Afeta qualquer aparelho sem WebGL2 no worker (F11, F12; por exemplo, um navegador sem `OffscreenCanvas` com WebGL2). Correções possíveis (decisão do controlador): no núcleo, tratar a primeira exceção do `recognizeForVideo` como falha do reconhecedor (`sem_suporte`, que sugere o computador) em vez de `sem_leitura`; ou passar ao MediaPipe um `ImageData` em vez do `ImageBitmap` no caminho CPU; ou não aceitar o CPU quando não houver WebGL2 no worker. Reprodução: build de conferência, `CPU=1 PARAR_NO_4=1 DIST=<dist-conf> node conferir.cjs`.
- **A2 (antes O4; média, código de produção, regra D3; item próprio): a tolerância do confirmador não acompanha um aparelho lento.** A tolerância do confirmador é `max(TOLERANCIA_MS, 2 × período atual)` (D3; revisão 1, N5), com o período **alvo** (200 ms a 5 quadros/s → 400 ms), mas o intervalo **real** entre duas leituras é o tempo do quadro quando ele passa do período (o próximo só é pedido depois da resposta). Com 318 a 405 ms de média e p95 de 373 a 471 ms, parte das distâncias entre leituras passa de 400 ms e a contagem do segurar recomeça: a confirmação levou 1 483 a 2 117 ms de gesto segurado nas rodadas que passaram (o ideal é cerca de 1 000 ms), e numa rodada intermediária das quatro sabotagens (`sab2-*`, com o ✌️ injetado por 2 s; na `sab2-guarda`, média 335 ms e p95 429 ms) o gesto **não chegou a confirmar** em nenhuma das quatro (5 a 7 ERR a mais, nos passos 6 e 7, sem relação com as sabotagens). O script passou a segurar por até 4 s, cortando quando a `rpc` sai, e as rodadas finais (`run5`, `run6` e `sab3-*`) confirmaram. Num aparelho com 350 a 400 ms por quadro, a situação diz "reconhecendo" e um gesto segurado por 1 a 2 s pode não disparar. Possível ajuste (decisão do controlador): a tolerância usar o intervalo medido entre leituras (por exemplo, `max(TOLERANCIA_MS, 2 × max(período, média do ms por quadro))`), com o teste do confirmador ampliado. **Sonda da revisão** (`rev-t9/sonda-o4.mjs`, a regra de reinício do confirmador em JS puro, com ±50 ms de variação no tempo do quadro e 15 ms de busca): um gesto segurado por 2 s confirma em **95 %** das tentativas com 300 ms por quadro, **74 %** com 340, **43 %** com 370 e **23 %** com 390 (segurado por 1,2 s: 84, 55, 27 e 14 %); o laço só para (`lento`) com a média acima de 400 ms, então nessa faixa a tela diz "reconhecendo" e o gesto quase nunca dispara, sem aviso. Encaminhamento: item próprio, junto do A1; no guia, o passo 6 manda anotar e reconhecer no computador se os ms por quadro passarem de cerca de 300 e os gestos falharem.
- **O1 (média, desempenho): no Chromium *headless*, o GPU é por software e lento.** 318 a 405 ms por quadro em média (p95 373 a 471, em seis rodadas): o laço reduziu para 5 quadros/s como a D11 manda, e a média fica perto de `MS_PARA_PARAR`: na `run2` e na `run3` o laço chegou a `lento` (a presença disse `lento`; na `run3`, aos 100 e aos 124 s do carregamento) e encerrou o worker, que só voltou com um toque (D11: nunca sozinho). O comportamento é o desenhado; o número é do ambiente. Num celular com GPU de verdade o número deve ser outro; só o passo 6 do guia mede. Por isso o gesto foi segurado pela porta por até 4 s (cortado quando a `rpc` sai), não 1,2 s: ver A2.
- **O2 (baixa, ruído no console):** o MediaPipe escreve no console do worker (e o Chromium repete na página) 45 linhas de log da biblioteca por carga, inclusive `INFO: Created TensorFlow Lite XNNPACK delegate for CPU.` como `console.error`. Nenhuma tem quadro, ponto da mão, pontuação, token ou código; mas um `console.error` a cada carga pode confundir quem diagnostica. Fica registrado.
- **O3 (premissa F14/F17):** o `vite preview` comprime o `.task` (gzip, 6,3 MB) e não o `.wasm`; a compressão da Vercel é premissa (F17) e vai ao passo 3 do guia.

**Sabotagens do script de conferência** (cada uma liga só uma mudança; nenhuma altera o repositório; rodada `sab3-*`, com o script definitivo, uma de cada vez; a primeira rodada, `sab-*`, deu as mesmas falhas, e a intermediária, `sab2-*`, as mesmas mais as do A2):

| # | Sabotagem | Resultado |
|---|---|---|
| S1 `guarda` | cópia do build em que a guarda de rede do worker deixa passar qualquer endereço (`textoPermitido` devolve `true`; o `self.import` continua definido), servida a todas as páginas | 1 ERR (103/104): "nenhuma requisição para fora da origem" — o worker do `/camera` fez **uma** `POST https://odml.pa.googleapis.com/v1/log` (a telemetria F6), vista pelo `context.on('request')` e barrada pela rota de recusa e pelo `host-resolver-rules` (nada saiu do computador); o contador ficou em 0 e o registrador parou depois da falha de rede. Uma primeira versão (a guarda simplesmente não instalada) não chegou à asserção: sem a guarda não há `self.import`, o núcleo não importa o carregador e o reconhecedor nem carrega (8 ERR nos passos 2 a 4; log `sab-guarda-v1-sem-instalar.log`) — a guarda é pré-requisito da carga, o que falha para o lado seguro |
| S2 `matriz` | o retransmissor aceita `broadcast` e presença de cliente em `gestos:*` | 6 ERR (98/104): `broadcast` e presença da câmera no próprio tópico com `ok`; `broadcast` do palco e do `obs_camera` com `ok`; "nada de cliente entregue em `gestos:*`"; e a troca de cena do gesto 1 não foi a primeira: o `broadcast` forjado da sonda (remetente e dispositivo inventados) chegou ao palco e foi **executado** (`setCurrentScene` a mais). Mostra que o palco confia no tópico: a proteção é a matriz (ninguém envia em `gestos:*`), como a D2 decide |
| S3 `rpc-intervalo` | a `rpc` falsa `enviar_gesto` sem o intervalo de 2,5 s | 1 ERR (103/104): "a 2 s: `intervalo` e nada ao palco" — a função respondeu `enviado` e o gesto foi entregue ao palco (que ainda o descarta pelo próprio intervalo; por isso a asserção olha a resposta e a entrega) |
| S5 `worker-supabase` (correção 1) | build da S1 (guarda que deixa passar tudo) e um `fetch` do worker do `/camera` ao Supabase falso (`/rest/v1/cenas`), host aceito para as páginas | 1 ERR (104/105): a asserção nova ("nenhum `fetch`/`xhr` para fora da origem do app sem a marca do `fetch` da página") pega o pedido; a de antes ("nenhuma requisição para fora da origem, exceto …") passa, como a revisão apontou (I2) |
| S4 `terminate` | cópia do build em que o `fechar` do reconhecedor não chama `worker.terminate()` | 8 ERR (96/104): o worker do `/camera` não é encerrado no "no computador" (item 8), nem com a página escondida (10), nem na revogação (9), nem no encerramento (11), nem no desligar do `/controle` (13); o do `/obs/camera` também não; os workers vazados se acumulam |

**O que o ambiente não deixa medir** (vai ao passo do responsável): GPU de verdade no *headless* (só SwiftShader; desempenho num celular, o degrau 10 → 5 e o `lento` reais); o reconhecimento de uma **mão real** (nenhuma imagem de pessoa; o modelo não pontuou nada no padrão de teste); o **iPhone** (WASM SIMD, worker de módulo, WebGL2 no worker, `<video>` fora da página; F12, F13); o **OBS real** (Fonte do `/obs/camera` fora da cena no ar, F18; CEF); a Vercel (compressão, cache, licença servida; F14, F17); bateria e calor em 1 hora.

**Checagens do repositório:** `npm run check-docs` e `npm run check-doc-secrets` com 0 erros depois das edições; `npm run check` completo com 0 erros como último ato, sobre exatamente estes três arquivos (relatório da tarefa). `supabase/README.md` passou de 318 para 366 linhas (mínimo 317, não encolheu); `docs/verificacoes/README.md`, de 155 para 156 (mínimo 146).

**Dupla verificação** (feita pelo implementador, sem subagentes; a revisão independente da tarefa fica com o controlador):

| # | Abordagem | Comando / método | Resultado |
|---|---|---|---|
| V1 | leitura cruzada do guia com a migração `20261128093000_gestos.sql`, o `vercel.json`, o `vite.config.ts` e as frases fixas do código (`GESTOS`, `TEXTO_DA_SITUACAO_DOS_GESTOS`, `TEXTO_DA_CAMERA.gestos`, `TEXTO_DOS_GESTOS`) | leitura e `grep` | 3 nits de documentação, corrigidos: o emoji da mão aberta (✋, não 🖐️), as frases da linha da câmera na aba ("aguardando o vídeo", "lento neste aparelho", "sem suporte neste aparelho", diferentes das do status do toque) e o olho da Fonte no OBS ("pode contar como não visível", em vez de afirmar); reconferência pontual: `check-docs` 0 |
| V2 | checagens do repositório e os testes que leem o guia | `npm run check-docs`, `npm run check-doc-secrets`, `npx vitest run supabase/tests/rls.test.ts -t "guia"` (3 testes) e `npm run check` | 0 erros; 3/3 |
| Âncoras | cada `#L` deste registro aberto no arquivo | `sed -n` nas linhas 18, 53, 68, 281–326, 335, 349, 363 de `supabase/README.md` e 119 de `docs/verificacoes/README.md` | conferem |

| Correção 1 | revisão independente da rodada 1 (spec ✅; I1, I2, N1–N6) | A2 promovido a achado com os números da sonda da revisão; linha do aparelho lento no passo 6 do guia; asserção do worker reescrita e endurecida no script (marca do `fetch` da página), com a S5; N1–N5 no texto; conferência de novo (`run7`, 105/105; S5, 1 ERR); `check-docs`, `check-doc-secrets`, testes do guia e `npm run check` | 0 erros |

Nits corrigidos (não zeram a contagem): os três de V1 e N1–N5 da revisão.

**Revisão final da etapa (Passo 3 do plano):** vem como **revisão própria do controlador**, depois deste commit (VER-058 a VER-066 juntos); o que ela achar vira item próprio, com registro.

**Passo do responsável (Passo 6 do plano):** **pendente**. Nenhum dos nove passos de "Gestos (E5)" foi feito; as pendências da E1 a E4 (VER-020, VER-031, VER-044, VER-055) continuam sem confirmação neste repositório. A conferência real vai para o registro seguinte.

**Revisão focada da rodada de correção 1:** aprovada; 0 críticos, 0 importantes. Conferiu o A2 com os números da sonda, a linha do guia, a asserção endurecida (o `fetch` do worker não leva a marca; `sab-worker-supabase` com 1 ERR; `run7` 105/105) e as âncoras. Nits: (a) a condição `!x.fim` no filtro `semMarca` do script de conferência é morta e inofensiva (script fora do repositório); (b) maiúscula no início da frase do A2, corrigida; (c) `run5`/`run6` com o script anterior, já dito acima. Reconferência pontual (nit de documentação): `npm run check-docs` e `check-doc-secrets`.

## Riscos

- **Achado A2** (acima): num aparelho com cerca de 300 a 400 ms por quadro, o gesto segurado pode não disparar, com a tela em "reconhecendo"; item próprio. O guia (passo 6) manda anotar e reconhecer no computador.
- **Lacuna da rede do worker:** o Playwright atribui o pedido de um worker dedicado ao quadro da página (`rq.frame()` não lança; sonda `sonda-req-worker.cjs`), então o pedido do worker não é identificável diretamente. Até a correção 1, um pedido do worker ao Supabase ou às fontes não seria distinguido de um da página; desde ela, o script marca os `fetch` da página e conta como ERR todo `fetch`/`xhr` para fora da origem do app sem a marca (prova: S5). Fica de fora um pedido do worker que não seja `fetch`/`xhr`/`eventsource` (por exemplo, `importScripts` ou `import()` para fora da origem: a guarda os barra, e os testes de unidade dela cobrem); a D9 é provada pela guarda e pelos testes `guarda-*`, não só por esta conferência.
- **Achado A1** (acima): o caminho CPU sem WebGL no worker não reconhece nada e a memória cresce; pendente de decisão do controlador (item próprio). O guia (passo 6) já manda anotar um celular que mostre "reconhecendo" sem nenhum gesto disparar e reconhecer no computador.
- **Configuração real não exercitada:** a oitava migração, o `realtime.send` dos gestos e dos avisos, a entrega pelo servidor do Realtime, o deploy na Vercel (WASM, modelo, cache, licença), a Fonte do OBS e o celular só foram provados em PGlite e no navegador com tudo simulado, exceto o modelo e o worker. A `rpc` falsa segue a função, mas não é ela: a trava, o índice `messages_replay_index` e o fuso de `inserted_at` são provados só em PGlite (VER-060).
- **Conferência no build de conferência:** as 104 asserções rodaram sobre a cópia com os quatro ganchos (52 linhas, marcadas `CONFERÊNCIA`); os ganchos só observam e, numa janela pedida pelo script, trocam a saída do reconhecedor. O build real foi gerado com os mesmos arquivos grandes, mas não passou pelo roteiro inteiro.
- **O que só o aparelho e o OBS reais mostram:** a mão real e os 7 gestos; o gesto rápido e os dois em menos de 3 s com uma pessoa; desempenho e bateria (D11); iPhone (F12, F13); a Fonte fora da cena no ar (F18); a compressão da Vercel (F17).
- **Observações O1 a O3** (acima): pendentes de decisão do controlador.
- **Decisões oferecidas ao responsável** (Passo 4 do plano, feito pelo controlador no relato da tarefa; o que ele decidir vira item próprio):
  - as decisões D1–D14 do PLA-006:
    - D1, onde fica cada coisa e o núcleo comum `src/domains/canal/` (fecha o N6 do VER-056);
    - D2, o gesto pela função `enviar_gesto` para `gestos:<uid do palco>`, em que nenhum cliente envia;
    - D3, segurar 1 s, intervalo de 3 s, e 2,5 s no banco e no palco;
    - D4, o interruptor por `definir_gestos_ligados` com o aviso pelo servidor, desligar nunca limitado;
    - D5, onde reconhecer (`definir_reconhecimento`, `situacao_dos_gestos`; nulo = celular);
    - D6, o palco executa o gesto pelo caminho do toque; confirmação no `/controle` e no painel;
    - D7, o interruptor na tela;
    - D8, nenhum quadro sai do aparelho;
    - D9, a dependência, os arquivos e a integridade da própria origem, a telemetria bloqueada e a licença;
    - D10, os quadros por um `<video>` fora do DOM, 256 px, 10 quadros/s;
    - D11, desempenho, bateria e o aparelho que não aguenta;
    - D12, a situação dos gestos na presença e na tela;
    - D13, o N3 do VER-056 e a guarda única por rota;
    - D14, o que se prova onde;
  - os ajustes do DES-001 que elas sugerem:
    - §6.1, §8 e §10.1: os gestos saem pela função `enviar_gesto` para `gestos:<uid do palco>`, em que nenhum cliente envia, no lugar do Broadcast em `episodio:<id>:video`;
    - §7: `definir_gestos_ligados` avisa pelo servidor, sem aviso do cliente em `:controle`; nulo em `reconhecer_no` = celular;
    - §8, Segurança, "Toda função": a E5 cria quatro;
    - §8: a autoria do gesto em `registro_acoes` é posta pelo servidor;
    - §11: a telemetria do MediaPipe bloqueada pela guarda de rede; **aceitar as métricas exige consentimento informado (F6) — decisão do responsável** (passo 4 do guia);
    - §9: o `/camera` mostra o último gesto no status do toque;
    - §15: o aparelho lento para o reconhecimento e sugere o computador;
  - as pendências que já aguardam: as decisões D1–D16 do PLA-004 e os ajustes do DES-001 (VER-044); a mudança da D6 registrada no VER-047; a mudança de desenho da sinalização de vídeo (D2 do PLA-005, revisão 1, C1) e as decisões D1–D14 do PLA-005 (VER-055); as correções do VER-048 e a piscada no ar numa queda breve do ICE (VER-049, Riscos; medida no VER-055); a D7 do PLA-002 e o Passo 3 da Tarefa 8 do PLA-003.
- **Pendências do "Ao fim da E5"** (PLA-006) que continuam: a migração e a conferência real dependem do responsável; o limite N5 (`pode_usar_canal` afrouxada só é pega pelos testes de banco); um membro pode manter o "ligar" bloqueado alternando (revisão 3, N17); a Fonte do OBS fora da cena (F18); nenhuma imagem de pessoa fora do ensaio consentido.
- **Âncoras de registros antigos:** a seção nova (linhas 281–326 do `supabase/README.md`, mais a linha em branco 327) desloca em 47 linhas as âncoras que apontam depois da linha 280 desse arquivo (as do VER-055, `#L287`, `#L301` e `#L314`, passam a cair 47 linhas acima do conteúdo que citavam: agora em 334, 348 e 362); a linha nova em `docs/verificacoes/README.md` (linha 119) desloca em uma as âncoras da linha 119 em diante nesse arquivo. Nenhum arquivo encolheu; o `check-docs` confere que nenhuma âncora passa do fim do arquivo.
- **Fora do contrato desta tarefa:** `supabase/migrations/README.md` (linha 108) ainda diz que "o passo de aplicar é da Tarefa 9 do PLA-006"; continua verdadeiro, mas pode citar o guia "Gestos (E5)" num próximo item que mexer na pasta.
- Scripts, capturas, os builds (real, de conferência e sabotados), as cópias da fonte e os logs ficam fora do repositório, na pasta temporária da sessão, e se perdem com o container.
