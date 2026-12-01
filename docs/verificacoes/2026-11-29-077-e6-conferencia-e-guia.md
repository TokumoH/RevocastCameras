# VER-077 — E6, Tarefa 8: conferência no navegador do fluxo inteiro E1–E6, guia "Registro e checklist (E6)" e "Ao fim do projeto"

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-077 |
| Título | E6, Tarefa 8 (última do projeto): conferência no Chromium 153 do fluxo inteiro E1–E6 com dois builds de conferência servidos pelos cabeçalhos do `vercel.json`, sabotagens do roteiro, guia "Registro e checklist (E6)" em `supabase/README.md` com o passo do responsável, e o "Ao fim do projeto" |
| Gravidade | média |
| Tipo | documentação · verificação |
| Data | 2026-11-29 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | somente documentação |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-29-077-e6-conferencia-e-guia.md` |
| Arquivos | `supabase/README.md`, `docs/verificacoes/README.md`, `docs/verificacoes/2026-11-29-077-e6-conferencia-e-guia.md` |

## Problema

As Tarefas 1 a 7 da E6 (VER-070 a VER-076) provaram cada peça com testes de unidade, PGlite e, na Tarefa 7, a CSP no Chromium. Faltavam: (1) ver o fluxo inteiro E1–E6 funcionando junto, no navegador, com o build real sob a CSP (o registro alimentado pelo toque e pelo gesto até a aba Ao vivo, o recorte por papel, a recusa dos registros forjados, o limite, a paginação, o checklist até "Tudo pronto", a versão com dois builds, o resumo do ensaio e o encerramento); (2) o guia do responsável para ligar a E6 de verdade (a nona migração antes do build, a variável de sistema da Vercel, a CSP no deploy, o OBS e os celulares), com os encaminhamentos das revisões das Tarefas 6 e 7; e (3) a lista única do que espera o responsável no fim do projeto. Sem isso, o responsável não teria a ordem segura do deploy (a janela em que nada é registrado) nem saberia que o campo "CSS personalizado" da Fonte do OBS e a Vercel Toolbar dos Previews colidem com a CSP.

## Era proposital?

Sim. O [PLA-007](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md), Tarefa 8 (Passos 1, 2, 3 e 7, "Ao fim da E6"), deixa para a última tarefa a conferência do fluxo inteiro, o guia e o passo do responsável, como o PLA-006 fez no [VER-066](2026-11-28-066-e5-conferencia-e-guia.md). Divisão do controlador (a mesma da E5): esta tarefa faz a conferência no navegador, o guia, o passo do responsável, o "Ao fim do projeto" e este registro; a revisão final da etapa inteira (Passo 4, inclusive a varredura das esperas por voltas fixas do laço do VER-068) fica com o controlador, depois do commit, como revisão própria; a oferta das decisões (Passo 5) vai no relato, com a lista preparada em "Riscos".

## Solução

- **Conferência no navegador** (Passo 1), fora do repositório (scripts, builds e capturas na pasta temporária da sessão, `sdd-e6/t8/`):
  - **dois builds de conferência** de uma cópia da fonte com os ganchos inertes da E5 (`ganchos.py` do VER-066/VER-067: o gancho do núcleo do reconhecedor troca só a **saída** do modelo real enquanto o script pede, para injetar o gesto pela porta), `vite build` com `VITE_SUPABASE_URL=https://exemplo.supabase.co`, `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_teste` e `VERCEL_GIT_COMMIT_SHA` de 40 `a` (versão `aaaaaaa`) e de 40 `b` (`bbbbbbb`), 0 erros;
  - **dois servidores estáticos** (um por build, `localhost:4180` e `localhost:4181`) com as rewrites e **todas** as regras de `headers` do `vercel.json` do repositório, casadas pelo caminho pedido (o mesmo servidor da Tarefa 7);
  - o **Supabase falso** das E3–E5 ampliado para o fluxo inteiro: Auth com o **Google simulado** (`/auth/v1/authorize` devolve o código ao `redirect_to`; a troca PKCE em `/auth/v1/token?grant_type=pkce` cria o usuário e a linha de `membros` no primeiro login, como o gatilho) e o anônimo; `papel_atual` lido de `membros_permitidos` pelo e-mail; PostgREST genérico com projeção do `select`, filtros `eq`, ordem, `insert`/`update`/`delete` só para `equipe`/`admin` e `membros_permitidos` só para `admin`; Storage com o envio por `XMLHttpRequest` guardando os bytes e as URLs assinadas devolvendo-os; `registro_acoes` **sem** `insert` direto (`42501`); as `rpc` das migrações anteriores e as duas da nona com a semântica da migração: `registrar_acao` (só `obs_palco`; exatamente um autor; episódio ativo, senão `55000`; ação e alvo coerentes, aviso do próprio episódio; membro com papel na hora; gesto publicado em `gestos:<uid desta sessão de palco>` nos últimos 2 min com o mesmo `gesto_id` e `dispositivo`, ação e alvo do mapa, uma linha por `gesto_id`, senão `22023`; 60 por minuto e 600 por hora por episódio, `54000`; hora com microssegundos, modo e origem postos pelo servidor) e `registro_do_episodio` (só membros, `42501` para dispositivos; limite de 1 a 100 e cursor só com os dois campos, senão `22023`; ordem `criado_em desc, id desc` com o cursor `(criado_em, id) <`; nome do membro e tipo e rótulo do dispositivo só para `equipe`/`admin`);
  - o **Realtime por um WebSocket de verdade** em TLS local (o servidor é o retransmissor falso): o navegador abre o WebSocket nativo para `wss://exemplo.supabase.co`, que o `--host-resolver-rules` manda ao retransmissor Phoenix das E4/E5 com a matriz da D2 do PLA-006 (lição da Tarefa 7: o `routeWebSocket` do Playwright escapa da CSP). A presença passou a guardar uma meta por conexão em cada chave (como o Phoenix), para duas páginas do mesmo membro não se apagarem;
  - o **obs-websocket falso** em TCP (`127.0.0.1`, com a senha) e o `window.obsstudio` falso do palco (nível 4, gravação e Replay Buffer ativos, as cenas `Cena Geral` e `Cena Close`);
  - por contexto, uma rota de recusa para tudo que não é uma das duas origens, o Supabase falso ou as fontes do Google (respondidas aqui); a escuta de `securitypolicyviolation` em cada página e em cada worker, os problemas de CSP do DevTools (Audits) e o console;
  - Chromium 153.0.8010.12 do Playwright 1.63 do ambiente, *headless*, com a câmera falsa (padrão de teste, sem pessoa); o `/camera` com o Wake Lock simulado (o *headless* recusa com `NotAllowedError`, VER-051), para o item "Tela do celular ligada" poder ficar pronto;
  - mídia **sintética gerada no script**: um WAV de 0,4 s (senoide) e um PNG de 1×1; nomes de membro como os da semeadura (`Adm`, `Ana`, `Bia`) e e-mails `@revocast.test`.
- **Roteiro** (`roteiro.cjs`), na ordem do Passo 1: E1 (fora da lista, admin, Membros), E2 (Biblioteca, cenas, mapa, episódio e avisos), E3 (palco, modo teste, `/controle` a 320 px claro e escuro com cena, som, aviso mostrado e oculto, clipe pendente → ok e marcador), E4 (câmera, `/obs/camera`, tela preta), E5 (gestos, ✌️ injetado), E6 registro (linhas na aba em até 3 s, recorte por papel, três forjados, 🤟 → clipe, limite, 120 linhas pelo cursor), E6 checklist (cena ausente, dois builds, `/controle` de outra versão, confirmação com pendência, "Tudo pronto", resumo do ensaio, 320 px e zoom de 200 %, iniciar), encerrar (gestos desligados, histórico na aba Episódios) e a CSP e a rede de todas as páginas do roteiro.
- **Guia "Registro e checklist (E6)"** (Passos 2 e 7) em `supabase/README.md`, em "Lógica", depois de "Gestos (E5)": os nove passos do responsável (pendências; a variável de sistema da Vercel e o domínio do Supabase; a nona migração **antes** do build, com a janela de deploy; as quatro consultas e a ordem migração → publicar → recarregar tudo fora de um programa, com o limite da D7 neste deploy; a CSP em Production ou com a Toolbar desligada, sem liberar `vercel.live`, o "CSS personalizado" vazio nas Fontes do OBS e a versão mínima, Chromium 97 e Safari 16, por causa do `'wasm-unsafe-eval'`; o ensaio com o checklist e o resumo; a apresentadora; as decisões; nada de dado pessoal), como ler o registro, a consulta opcional da D4 e a tabela das D2–D5, D7, D8 e D12. As linhas de "Propósito", "Onde", passo 1 de "Lógica", passo 4 de "Exemplo" e o risco da nona migração passam a citar o guia; um risco novo diz o que o guia não conferiu.
- **"Ao fim do projeto"** e a lista das decisões para o relato: em "Riscos", abaixo.

## Por que esta solução

- O fluxo é conferido com o **build real sob a CSP real** (os cabeçalhos lidos do próprio `vercel.json`) e o Realtime pelo WebSocket nativo: o que roda é o que vai para a Vercel, e uma violação de CSP em qualquer página, em qualquer momento do roteiro, reprova. A única coisa trocada no build é a saída do reconhecedor durante a injeção (o modelo real roda em todo quadro), como na E5.
- O Supabase falso reproduz a semântica das migrações no lugar onde ela decide (as `rpc`), e o roteiro **chama as `rpc` diretamente** com o token de cada sessão (a apresentadora lendo o registro; o palco forjando três linhas; o palco tentando ler), além de usar as telas: assim o recorte por papel e o vínculo do gesto são exercitados pela sessão de quem não deveria conseguir, não só pela tela que já não pede.
- **Dois builds com versões diferentes** são a única forma de ver a D7 de verdade (a versão vem do `define` do build); servi-los em duas origens com os mesmos cabeçalhos mantém a CSP em todas as páginas.
- As sabotagens atacam o que o roteiro promete provar (o vínculo do gesto, o recorte por papel, o resumo sem dado pessoal e a CSP com o hash), uma de cada vez, no mesmo roteiro; cada uma derruba a asserção que deveria derrubar.
- O guia fica em "Lógica", ao lado de E3–E5, para não criar uma 12.ª seção fora da estrutura dos READMEs (`CLAUDE.md`); só acrescenta linhas (o arquivo não encolhe).

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| `routeWebSocket` do Playwright para o Realtime (como nas E3–E5) | Troca o `WebSocket` da página por um falso ao qual a CSP não se aplica (achado da Tarefa 7): a asserção da CSP passaria mesmo com `connect-src` errado |
| Semear as 120 linhas direto no banco falso | Não provaria o limite nem a gravação pelo palco; as 120 saem de toques reais, em duas rajadas separadas pela janela de 1 min |
| Conferir "Mostrar mais antigas" no painel que ficou aberto durante as rajadas | Esse painel acumula as 120 linhas pelas releituras (correto: nenhuma lacuna), sem pedir página pelo cursor; a primeira rodada mostrou isso (achado de método abaixo). A paginação é conferida num painel aberto depois, com 50 → 100 → 120 |
| Um terceiro build só para a sabotagem do resumo | A sabotagem troca, no trânsito, o texto do bundle (o resumo passa a levar o rótulo da primeira linha da tabela de dispositivos); mesmo efeito, sem mais um build pesado |
| Medir o zoom de 200 % como viewport de 160 px (VER-054) | 200 % de um celular de 320 px estoura elementos que já existiam antes da E6 (VER-054); o zoom do navegador numa janela de 1280 px a 200 % (640 px CSS, escala 2) é o caso do plano ("zoom de 200 % sem rolagem horizontal"); os 320 px são medidos à parte |
| Playwright como dependência do projeto (`npm run check`) | Dependência nova contra a D10; a conferência é manual, como na E1 a E5 |
| Corrigir aqui algum achado de código | O contrato desta tarefa é só documentação; nenhum achado de código apareceu |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`supabase/README.md`](../../supabase/README.md#L18) | 18 | "Propósito": o README também diz como ligar o registro, o checklist, a versão e a CSP |
| [`supabase/README.md`](../../supabase/README.md#L53) | 53 | "Onde": a nona migração é aplicada pelo guia "Registro e checklist (E6)" |
| [`supabase/README.md`](../../supabase/README.md#L68) | 68 | Passo 1 de "Lógica": caminho da E0 à E6, a nona migração na ordem e quem aplica só da terceira à nona, …, só a nona |
| [`supabase/README.md`](../../supabase/README.md#L334-L394) | 334–394 | Seção nova "Registro e checklist (E6)": os nove passos (Vercel no 2; migração e janela de deploy no 3; consultas, publicar, recarregar e o limite da D7 no 4; CSP, OBS, Toolbar e versão mínima no 5; ensaio e resumo no 6; apresentadora no 7; decisões no 8; dado pessoal no 9), "Como ler o registro", a consulta opcional da D4 e a tabela das D2–D5, D7, D8 e D12 |
| [`supabase/README.md`](../../supabase/README.md#L403) | 403 | Passo 4 de "Exemplo": `20261128190000` no `migration repair` |
| [`supabase/README.md`](../../supabase/README.md#L418) | 418 | Risco da nona migração: aplicar antes do build da E6, pelo passo 3 do guia |
| [`supabase/README.md`](../../supabase/README.md#L436) | 436 | Risco novo: guia não conferido num projeto real; o que a conferência não mede |
| [`docs/verificacoes/README.md`](README.md#L130) | 14, 130 | Campo "Arquivos" e linha do VER-077 em "Onde" (o exemplo continua `078`, o próximo número livre) |
| este registro | — | Novo |

**Deslocamento de âncoras antigas** (a seção nova entra antes de "## Exemplo", na linha 334; tudo daí para baixo desce **62** linhas): `supabase/README.md#L335` e `#L349` (VER-066, linhas 72 e 73) passam a apontar para linhas em branco do guia da E6, e o conteúdo antigo está em L397 e L411; `#L363` (VER-066, linha 74) passa ao guia (o risco citado está em L425); `#L369` (VER-067, linha 115) idem (o risco do guia da E2, citado como contexto, está em L431); `#L355` (VER-070, linha 17) passa ao guia (o risco da oitava migração está em L417). Nenhuma passa do fim do arquivo (436 linhas; o `check-docs` confere só isso), e a D1 do PLA-007 classificou o deslocamento das âncoras deste README como "fica fora" (corrigir é item de documentação se o responsável pedir). As âncoras de L18 a L326 não mudam (as edições acima delas são na mesma linha).

## Lógica

| Passo | Antes | Depois |
|---|---|---|
| Responsável quer ligar a E6 | "o passo de aplicar entra no guia na Tarefa 8" | Nove passos na ordem segura: Vercel (variável de sistema), migração **antes** do build, consultas, publicar, **recarregar tudo fora de um programa**, CSP (Production, CSS das Fontes vazio, versões mínimas), ensaio com o checklist e o resumo |
| Saber se a nona migração entrou certa | Não escrito | Quatro consultas com o esperado (2 funções; `false`; só `registro_acoes_membros_le`; o tamanho, anotado) |
| Fluxo E1–E6 junto | Provado por partes (unidade, PGlite, Tarefa 7 só a CSP) | Visto no Chromium com o build e os cabeçalhos reais: 111 asserções, 0 erros; 4 sabotagens pegas |

```mermaid
flowchart LR
    G[Google simulado<br/>PKCE] --> PA[/painel aaaaaaa<br/>admin/]
    PA -->|Membros, Biblioteca,<br/>cenas, mapa, episódio| DB[(Supabase falso<br/>semântica das 9 migrações)]
    CT[/controle 320 px<br/>apresentadora/] -->|toque :controle| RT{{Realtime TLS local<br/>matriz D2}}
    CAM[/camera<br/>gesto injetado/] -->|rpc enviar_gesto| DB
    DB -->|realtime.send gestos:uid| RT
    RT --> PL[/obs/palco<br/>OBS falso + obs-websocket/]
    PL -->|estado no ar :estado| RT
    PL -->|rpc registrar_acao| DB
    RT -->|par comandoId, ok| PA
    PA -->|rpc registro_do_episodio<br/>releitura em 1,5 s| DB
    CB[/camera e /controle<br/>bbbbbbb/] -. versão diferente .-> PA
```

## Exemplo

Rodada `run4` (o script definitivo), na ordem do Passo 1:

1. **E1:** `fora@revocast.test` pelo Google simulado (o `/auth/v1/authorize` com `provider=google`, a troca PKCE) → "Acesso não liberado", e a conta só perguntou `papel_atual`; `adm@revocast.test` cai no `/painel` com a aba Membros, que inclui `ana@revocast.test` (apresentadora) e `bia@revocast.test` (equipe).
2. **E2:** `aplauso.wav` (0,4 s, senoide gerada no script) vira o som "aplauso" e `cartaz.png` (1×1) a imagem, no Storage como `som/<uuid>.wav` e `imagem/<uuid>.png`; cenas `Geral` (`Cena Geral`) e `Close` (`Cena Close`); ✌️ → próxima cena e 🤟 → clipe; o episódio "Revoada de dezembro" com dois avisos (um com a imagem).
3. **E3:** o palco pareia e se identifica no obs-websocket; modo teste; a apresentadora entra pelo Google e cai no `/controle` (320 px); cena Close (`setCurrentScene`), som (o palco busca o áudio pela URL assinada), aviso com imagem mostrado e oculto, clipe (estado `pendente` e depois `ok` com o mesmo `comandoId`, `saveReplayBuffer`) e marcador (`CreateRecordChapter` no obs-websocket); cada toque publica o estado e grava a linha; da gravação até a linha na aba Ao vivo do painel, **1 045, 1 494, 1 464, 1 461 e 1 389 ms** (sem "Atualizar").
4. **E4:** câmera e `/obs/camera` pareados; o vídeo chega à Fonte; o `/camera` fica preto e sem `<video>` no DOM.
5. **E5:** gestos ligados pelo `/controle`; o reconhecedor real chega a "reconhecendo" (5 quadros/s, 354 ms por quadro no *headless*); ✌️ injetado → `enviar_gesto` → "Último gesto: ✌️ Próxima cena ✓" e a linha do gesto na aba em **1 580 ms**.
6. **E6, registro:** no painel de admin, os toques com "Ana" e o selo TESTE, o gesto com "Celular de gravação"; pela `rpc`, o admin recebe `membro_nome = "Ana"` e `dispositivo_tipo = "camera"`, a apresentadora as **mesmas linhas na mesma ordem** com os três campos nulos, e o palco `42501`. Forjados com o token do palco: gesto não publicado, 👍 publicado de verdade (sem ação no mapa) registrado como marcador e o ✌️ já gravado de novo → os três `22023`, nenhuma linha nova no banco nem na aba. 🤟 injetado → clipe gravado como gesto. Com **2** linhas no último minuto, 66 marcadores em sequência: **58** registrados (a janela chega a 60) e **8** recusados com `54000`, os 66 executados e com o estado `ok` publicado; depois da janela, mais 54 → **120** linhas. Um painel aberto agora: 50 → "Mostrar mais antigas" → 100 → 120, o botão some, duas páginas pedidas com o cursor (o `criado_em` em texto com microssegundos e o `id`), nenhuma linha repetida.
7. **E6, checklist:** sem `Cena Close` no OBS falso → "1 cena cadastrada não existe no OBS: …" pendente; com ela → pronto. Câmera pareada de novo pelo build `bbbbbbb` (o toque mostra "Versão do app: bbbbbbb") → "1 aparelho está em outra versão do app: recarregue-o." e "versão diferente do painel: recarregue esta página" na linha da câmera; o `/controle` do build `bbbbbbb` diz "O palco está em outra versão do app: …" (o de `aaaaaaa`, não). Câmera de volta ao `aaaaaaa`, vídeo de novo; "Iniciar o ao vivo" com os fixos sem marcar → "Há N pendências no checklist. Iniciar mesmo assim?" (cancelado, nada iniciado); os 14 automáticos prontos (do palco conectado à bateria em 100 %); marcados os 4 fixos (44 px ou mais) → **"Tudo pronto"**; "Copiar resumo do ensaio" → "Resumo do ensaio copiado." e o texto da área de transferência (1 592 caracteres) **sem nenhum dos 279 valores sentinela** (280 na `run5`) (e-mails, nomes, rótulos, uids, ids de dispositivo, episódio, cena, som, mídia, aviso, linha, gesto e comando, títulos e nomes de cena e de arquivo), com a contagem `toque/marcador: 113`, `gesto/proxima_cena: 1`, `gesto/clipe: 1` etc.; a aba Ao vivo a 320 px (claro e escuro) e com zoom de 200 % e o `/controle` com zoom de 200 % sem rolagem horizontal; iniciar com "Tudo pronto" pede só "Confirmar início"; um toque no ao vivo grava `teste = false` e aparece sem o selo.
8. **Encerrar:** episódio encerrado, `gestos_ligados = false`, o worker do `/camera` encerrado e a presença sem "reconhecendo" em 4,8 s, o `/controle` sem episódio; na aba Episódios, "Encerrado" e o "Registro" abre o histórico (50 linhas e "Mostrar mais antigas").
9. **CSP e rede:** CSP, `nosniff` e `Referrer-Policy` nas seis rotas e no script do worker; **nenhuma** violação (evento, Audits ou console) nas 14 páginas e nos workers; **nenhuma** requisição recusada pela rota (nada além das duas origens, do Supabase falso e das fontes do Google); nenhum pedido não previsto no Supabase falso. Os três erros de console são as respostas 403/400 que o roteiro provoca (o palco lendo o registro, os forjados, o limite) e o 400 do `/camera` depois de encerrar (sinal sem episódio ativo, `55000`).

## Verificação

**Builds** (fora do repositório; o `dist/` do repositório não foi tocado): cópia da fonte em `HEAD 5e28c30` com os ganchos da E5 aplicados por `ganchos.py` (aplicaram sem diferença de contexto), `vite build` para `dist-a` e `dist-b`, 0 erros; `aaaaaaa` e `bbbbbbb` embutidos (procurados no bundle); o script em linha do `index.html` é o mesmo do repositório (o hash do `vercel.json` vale).

**Conferência no navegador** (`conferir.cjs` + `roteiro.cjs`):

Rodada `run4` (V1; a `run5`, V2, está abaixo):

| Grupo | O que foi conferido | Resultado |
|---|---|---|
| E1 acesso | /entrar mostra "Entrar com Google"; e-mail fora da lista (Google simulado, PKCE) → "Acesso não liberado"; o login passou pelo /auth/v1/authorize com provider=google e pela troca do código; a conta fora da lista só pergunta papel_atual (nenhuma tabela lida); admin entra pelo Google simulado e cai no /painel; painel do admin com a aba Membros; aba Membros inclui ana@revocast.test como apresentadora; aba Membros inclui bia@revocast.test como equipe | 8/8 |
| E2 preparação | Biblioteca envia o som sintético (aplauso.wav) e cria o som "aplauso"; Biblioteca envia a imagem sintética (cartaz.png); Storage recebe som/&lt;uuid&gt;.wav e imagem/&lt;uuid&gt;.png (sem o nome do arquivo no caminho); cena "Geral" (Cena Geral) incluída; cena "Close" (Cena Close) incluída; mapa: ✌️ → próxima cena; mapa: 🤟 → clipe; episódio "Revoada de dezembro" criado (rascunho); aviso "Inscrições abertas" incluído (com a imagem); aviso "Sorteio no fim" incluído; episódio com dois avisos | 11/11 |
| E3 toque | /obs/palco pareia pelo link; palco identificado no obs-websocket (ws://127.0.0.1); aba Ao vivo liga o modo teste do episódio; apresentadora (incluída pela aba Membros) entra pelo Google e cai no /controle; /controle segue o modo teste; /controle → palco: cena Close (executado e registrado); /controle → palco: som aplauso (executado e registrado); /controle → palco: mostrar aviso (com imagem) (executado e registrado); /controle → palco: ocultar aviso (executado e registrado); clipe: estado pendente e depois ok, com o mesmo comandoId; clipe: o palco chamou saveReplayBuffer; /controle mostra o clipe com ✓; /controle → palco: marcador (pelo obs-websocket) (executado e registrado); o palco publica o estado no ar (:estado) para cada toque; /controle a 320 px, claro: sem rolagem horizontal nem elemento além da borda; /controle a 320 px, escuro: sem rolagem horizontal nem elemento além da borda | 16/16 |
| E4 câmera | /camera pareia pelo link; /obs/camera pareia pelo link; vídeo da câmera chega à Fonte /obs/camera; /camera: tela preta, sem &lt;video&gt; no DOM | 4/4 |
| E5 gestos | /controle liga os gestos (definir_gestos_ligados); worker do reconhecedor criado no /camera; reconhecedor real (MediaPipe no worker, com a CSP) em 'reconhecendo'; ✌️ injetado pela porta (build de conferência) → enviar_gesto; /controle: "Último gesto: ✌️ Próxima cena ✓"; registrar_acao do gesto aceito (vínculo com o gesto publicado e a ação do mapa) | 6/6 |
| E6 registro | a linha do gesto aparece na aba Ao vivo em até 3 s, sem "Atualizar"; cada linha de toque aparece na aba Ao vivo em até 3 s, sem "Atualizar"; linhas do toque com o nome do membro (painel de admin) e o selo TESTE; linha do gesto com origem "gesto" e o rótulo da câmera; descrição das ações com o alvo (cena, som, aviso no ar, aviso oculto, clipe); admin pela rpc: nome do membro nos toques e tipo "camera" com rótulo no gesto; apresentadora pela própria sessão: as mesmas linhas, na mesma ordem; apresentadora: linhas sem nome de membro, sem rótulo e sem tipo de dispositivo (recorte por papel, D5); o palco (dispositivo) não lê o registro (42501); registrar_acao forjado com um gesto não publicado → 22023; um gesto 👍 publicado de verdade (enviar_gesto); registrar_acao forjado com um gesto publicado mas outra ação do mapa → 22023; registrar_acao forjado com o mesmo gesto pela segunda vez → 22023; nenhum dos três forjados aparece (banco nem aba); nenhum insert direto em registro_acoes (o build grava só pela rpc); 🤟 injetado → clipe executado e registrado como gesto; ações em sequência: registradas até 60 linhas do episódio no último minuto; as seguintes dão 54000 (não registradas); todas executadas: o palco segue publicando o estado (ok) também das não registradas; cada recusada pelo limite tem o seu estado ok publicado; o episódio chega a 120 linhas (segunda rajada inteira registrada); a aba Ao vivo aberta durante as rajadas acumula as 120 linhas pelas releituras (sem lacuna nem repetição); "Mostrar mais antigas" com 120 linhas: 50 → 100 → 120 pelo cursor, e o botão some no fim; a tela pede 50 por vez e o cursor vai como o texto do criado_em (com microssegundos) e o id; nenhuma linha repetida nas três páginas | 25/25 |
| E6 checklist | palco falso sem a cena Close → "1 cena cadastrada não existe no OBS" pendente; com as duas cenas → "Cenas cadastradas existem no OBS" pronto; /camera do build bbbbbbb pareia de novo a mesma câmera; /camera mostra a própria versão no toque (bbbbbbb); painel aaaaaaa × câmera bbbbbbb → item de versão pendente; a frase "versão diferente do painel" na linha da câmera; /controle bbbbbbb com o palco aaaaaaa → aviso de versão; /controle aaaaaaa (mesma versão do palco) sem o aviso; câmera de volta ao build aaaaaaa: vídeo na Fonte de novo; com pendência, "Iniciar o ao vivo" pede confirmação ("Iniciar mesmo assim"); cancelar a confirmação não inicia; todos os itens automáticos prontos; com os fixos sem marcar, o resumo não diz "Tudo pronto"; marcados os 4 fixos com tudo pronto → "Tudo pronto"; marcações com alvo de pelo menos 44 px; "Copiar resumo do ensaio" → "Resumo do ensaio copiado."; o resumo traz versão, modo, checklist, dispositivos por tipo e a contagem por origem/ação; o resumo copiado não contém nenhum nome, e-mail, rótulo, uid, id nem título do roteiro; com "Tudo pronto", iniciar pede só "Confirmar início" (sem aviso de pendência); ao vivo iniciado; /controle mostra AO VIVO; toque no ao vivo: linha gravada com teste = false pelo servidor e mostrada sem o selo TESTE | 22/22 |
| E6 telas | aba Ao vivo (painel-320-claro): sem rolagem horizontal nem elemento além da borda; aba Ao vivo (painel-320-escuro): sem rolagem horizontal nem elemento além da borda; aba Ao vivo (painel-zoom200): sem rolagem horizontal nem elemento além da borda; /controle com zoom de 200 %: sem rolagem horizontal | 4/4 |
| E6 encerrar | encerrar o ao vivo; gestos desligados com o encerramento; a câmera para de reconhecer (worker encerrado; a presença não diz mais "reconhecendo"); /controle sem episódio ativo; aba Episódios: o episódio aparece como encerrado; aba Episódios abre o histórico do episódio encerrado (primeira página de 50, com "Mostrar mais antigas") | 6/6 |
| E6 CSP | /entrar: CSP, nosniff e Referrer-Policy na resposta; /painel: CSP, nosniff e Referrer-Policy na resposta; /controle: CSP, nosniff e Referrer-Policy na resposta; /obs/palco: CSP, nosniff e Referrer-Policy na resposta; /camera: CSP, nosniff e Referrer-Policy na resposta; /obs/camera: CSP, nosniff e Referrer-Policy na resposta; script do worker com CSP e nosniff; nenhuma violação de CSP em nenhuma página nem no worker, durante todo o roteiro; nenhuma requisição para fora da origem além do Supabase falso e das fontes do Google | 9/9 |
| **total** | | **111/111** |

**Sabotagens** (`sabotagens.sh`, uma por vez, no mesmo roteiro; as três primeiras param logo depois da asserção atacada):

| Sabotagem | O que muda | Asserção que caiu | Resultado |
|---|---|---|---|
| `rpc-sem-vinculo` | a `registrar_acao` falsa sem o bloco do gesto (sem a publicação em `gestos:<uid>`, sem a ação do mapa e sem a linha única por `gesto_id`) | as três dos forjados (`22023` → `200`) e "nenhum dos três forjados aparece" (banco 7 → 10 linhas) | pega: 4 ERR, nenhuma outra (65 OK antes de parar) |
| `sem-recorte` | a `registro_do_episodio` falsa devolve nome e rótulo também à apresentadora | "apresentadora: linhas sem nome de membro, sem rótulo e sem tipo de dispositivo" | pega: 1 ERR (62 OK antes de parar) |
| `resumo-com-rotulo` | o bundle em trânsito passa a juntar ao resumo o texto da primeira célula de rótulo da tabela de dispositivos | "o resumo copiado não contém nenhum nome, e-mail, rótulo…": achado `Celular de gravação` | pega: 1 ERR (96 OK antes de parar) |
| `sem-hash` | o servidor tira o `'sha256-…'` da `script-src` entregue | "nenhuma violação de CSP…": `script-src-elem` em todas as páginas (evento e Audits) | pega: 1 ERR, roteiro inteiro (110 OK) |

Total: **4/4 pegas**, cada uma derrubando só a asserção que ataca.

**V2 — rodada `run5`** (o mesmo roteiro, depois das sabotagens, com a lista de sentinelas ampliada com os quatro nomes de membro, 280 valores): **111/111**, 0 erros; da gravação até a linha na aba, pior toque 1 562 ms e gesto 1 548 ms; limite com 2 linhas na janela, 58 registradas e 8 recusadas; encerrar → worker encerrado e presença sem "reconhecendo" em 5,1 s; resumo sem nenhum sentinela; nenhuma violação de CSP nem requisição recusada. Duas rodadas seguidas sem erro (`run4` e `run5`) com o script definitivo.

**Rodadas descartadas:** `run1` (106/2) e `run2` (109/1) acharam erros **do script** (abaixo), corrigidos antes da `run4`; a `run3` foi interrompida por mim para recomeçar com o script final (a asserção do toque no ao vivo entrou depois de ela começar).

**Documentação:** `npm run check-docs` 0 erros (links relativos, "Onde" e campo "Arquivos" dos READMEs, padrão e número único do registro); `npm run check-doc-secrets` 0 erros (só `@revocast.test` e marcadores `<ref>`); o `supabase/README.md` passa de 373 para 436 linhas e o `docs/verificacoes/README.md` de 166 para 167 (nenhum encolhe).

**Achados de método** (do script, não do app):

- Primeira rodada (`run1`): a asserção do cursor caiu porque o painel aberto durante as rajadas acumulou as 120 linhas pelas releituras do topo (cada página nova sobrepõe a anterior, então a lista cresce sem lacuna) e o "Mostrar mais antigas" nunca precisou aparecer. Comportamento correto do componente (D6, `aplicarTopo`); a paginação passou a ser conferida num painel aberto depois das 120 linhas, e o painel que ficou aberto ganhou a asserção própria ("acumula as 120 sem lacuna nem repetição").
- Primeira e segunda rodadas: "a câmera para de reconhecer" olhava, na primeira, só as presenças que trazem `gestos` (com os gestos desligados a presença deixa de levar o campo, `gestosNaPresenca`) e, na segunda, a presença no instante em que o worker fechou, antes da remarcação (a presença é remarcada no máximo a cada 10 s, `PRESENCA_MINIMA_MS`). A asserção passou a esperar, até 35 s, o worker do `/camera` encerrado **e** a presença sem "reconhecendo"; a segunda rodada já mostrava o worker encerrado (0 vivos).
- Segunda rodada: acrescentada uma asserção (um toque no ao vivo grava `teste = false` e aparece sem o selo TESTE), porque até ali todas as linhas eram do modo teste.
- Primeira rodada: o tempo até a linha do toque foi medido tarde (43 s: a linha já estava na tela desde o item 3); passou a ser medido em cada toque, logo depois da gravação.

**Repositório:** `git status` com só os três arquivos desta tarefa; nenhum processo de navegador ou servidor vivo ao fim; `stash@{0}` intacto. `npm run check` (último ato): exit 0 — `typecheck` 0, `npm test` 83 arquivos e 3 474 testes (os mesmos da Tarefa 7: esta tarefa não muda código), `check-docs` 0, `check-doc-secrets` 0, `rpc:grants-check` 0 e `data-api:check` 0 (9 migrações), `check-deps-audit` 0.

**Revisão independente (rodada 1, depois desta entrega):** spec ✅, qualidade aprovada; 0 críticos, 1 importante e 3 nits, todos de documentação. Conferiu em fonte pública o que este registro deixava em aberto ('wasm-unsafe-eval' a partir do Chromium 97 e do Safari 16; o "CSS personalizado" do OBS injetado como `<style>`; a opção de variáveis de sistema da Vercel; a Toolbar). Correções (gravidade aceitável pela decisão (a): só documentação, sem código):
- **I1:** a lista única do "Ao fim do projeto" ganhou as correções do VER-048, os encaminhamentos das revisões da E6 e as decisões da T5 (botão aos 500) e da T6 (confirmação com o aviso); a lista do Passo 5 recebeu os mesmos itens, e as duas batem;
- **N1:** o passo 5 do guia cita o caminho exato da Vercel (Settings → General → Vercel Toolbar → "Pre-Production Deployments" = Off) e a barra em Production, que só aparece com a extensão do navegador;
- **N2:** a pendência da D7 completa ("o aviso de versão só vale do deploy seguinte em diante…");
- **N3:** o passo 5 diz iOS 16 ou mais novo para qualquer navegador do iPhone (todos usam o WebKit).

Reconferência pontual: `check-docs` 0, `check-doc-secrets` 0 e `npm run check` completo por último, exit 0.

Nits corrigidos (não zeram a contagem): N1, N2 e N3 da revisão (acima).

## Riscos

### O que o ambiente não deixa medir

- **Projeto Supabase real:** a semântica das nove migrações foi reproduzida no servidor falso (em JavaScript), não no Postgres; o Postgres foi provado pelos testes em PGlite das Tarefas 1 a 4. O `realtime.send` gravando em `realtime.messages` no projeto real, a trava (`pg_advisory_xact_lock`) sob concorrência real e o tamanho real do registro (D4) só a conferência do responsável mostra (passo 4 do guia).
- **Vercel:** a variável de sistema (F3), os cabeçalhos no deploy real (F5; o servidor local aplica o `vercel.json` como a documentação descreve), a compressão e a Toolbar dos Previews.
- **OBS real:** o CEF com a CSP (`'wasm-unsafe-eval'`, o script em linha por hash), o "CSS personalizado" das Fontes, a Fonte fora da cena no ar e o obs-websocket pela Fonte (bloqueado no Chromium moderno pela verificação de rede local, VER-044).
- **Celulares:** Wake Lock (simulado aqui), bateria real (o *headless* informa 100 %), Safari 16+ com o `'wasm-unsafe-eval'`, WebRTC numa rede real e o reconhecimento de uma **mão real** (o gesto foi injetado na saída do modelo).
- **Área de transferência:** concedida ao contexto do painel; num navegador real pode ser negada (F8; a aba mostra o texto numa caixa, coberto pelos testes da Tarefa 6).
- **Leitor de tela real:** não medido (só os papéis e textos no DOM).
- **Limite contado com as linhas dos itens 3 e 5:** quando a rajada começou, só 2 linhas do episódio estavam no último minuto (o carregamento do reconhecedor passa de 1 min); a asserção conta todas as linhas do episódio na janela, inclusive as dos itens anteriores que caem nela.

### Pendências conhecidas (as do plano, confirmadas ou não contrariadas pela conferência)

A autoria do **toque** continua declarada (o membro é conferido com papel na hora, não como o remetente real); um palco atual que não coopera ainda grava toque em nome de outro membro com papel e deixa de gravar o que quiser; uma edição do mapa com o palco no mapa antigo faz a linha daquele gesto ser recusada até a releitura (cerca de 3 linhas, mais se a releitura falhar; revisão 3, R2-I1), sem desfazer a ação; a `proxima_cena` e o `proximo_aviso` por gesto gravam o destino que o palco declara; o limite do registro (D3) descarta linhas num laço sem desfazer a ação (visto aqui: 8 marcadores executados e não registrados); o registro cresce sem apagar (D4, cerca de 5 MB por ano); o limiar da bateria é provisório (D8); a CSP depende de `*.supabase.co` e das fontes do Google (D12); a versão depende da variável de sistema da Vercel (F3); o deploy da E6 ainda mistura versões até a recarga, e o aviso de versão só vale do deploy seguinte em diante, enquanto a chave `versao` e o leitor tolerante não mudarem (D7); entre aplicar a nona migração e recarregar o palco nada é registrado; as sessões anônimas sem dispositivo acumulam em `auth.users` (limpeza manual, guia da E3); um painel esquecido com a aba Ao vivo visível mantém o projeto acordado pela sonda (D15); o limite N5 continua.

### Decisões para o relato (Passo 5 do PLA-007)

As decisões D1–D15 do PLA-007 e os ajustes do DES-001 que elas sugerem, para o responsável decidir (cada decisão vira item próprio):

- **§3** (projeto acordado): a sonda da D15, só com a aba Ao vivo visível, não é "tarefa para manter ativo", mas um painel esquecido aberto mantém o projeto acordado;
- **§7 e §8** (`registro_acoes`): escrito só por `registrar_acao`, com hora, modo e episódio do servidor; o gesto ligado a um gesto publicado, à ação do mapa e gravado uma vez; o toque com membro conferido; a autoria do toque continua declarada;
- **§8, "Toda função"**: a E6 cria duas (`registrar_acao`, `registro_do_episodio`), esta com o recorte de nomes por papel (19 funções em `public`);
- **§9** (aba Ao vivo): registro atualizado pelos eventos do estado no ar e histórico na aba Episódios; a versão do app nas telas;
- **§10.4** (checklist): completo, com marcações, os itens automáticos novos e o resumo; iniciar com pendência confirma (avisa, não bloqueia);
- **§15** ("histórico no painel" existe; retenção sem apagar, com os números da D4);
- **§11 e §13**: CSP no `vercel.json`; versão por `VERCEL_GIT_COMMIT_SHA`;
- junto das pendências da lista "Aguardam o responsável" do PLA-007 (inclusive as correções do VER-048 e a piscada do ICE) e dos encaminhamentos das revisões da E6: o `aoVersaoDoEstado` sem remetente (revisão da T6, N2, para a revisão final); o emoji do gesto no registro, que pede uma coluna nova (revisão da T5); o `data:`/`blob:` sem uso em `img-src`/`media-src` (VER-076); o "CSS personalizado" das Fontes do OBS liberado por hash (muda a D12); o "Mostrar mais antigas" desativado aos 500 linhas na tela (decisão da T5, VER-074); e iniciar com pendência mostrando uma confirmação com o aviso, sem bloquear (decisão da T6, VER-075).

### Ao fim do projeto

O projeto fica **completo segundo o DES-001** (E0–E6, §14), com as divergências registradas e oferecidas ao responsável em cada etapa. A E6 entregou: o **registro de ações** (escrito só por `registrar_acao`, lido por `registro_do_episodio`, na aba Ao vivo e na aba Episódios, sem apagar); o **checklist do episódio completo**; os **ajustes preparados** (versão do app em todas as páginas, resumo do ensaio sem dado pessoal, uma região de aviso no painel, CSP e cabeçalhos de segurança); **uma migração nova** (`registro_de_acoes`), **nenhuma dependência nova**, nenhuma tabela nova e o Realtime sem mudança.

**Espera o responsável (lista única do fim do projeto):**

1. **Aplicar as migrações** que ainda não aplicou (até a nona) e seguir os guias de `supabase/README.md` na ordem: Login Google (E1), Biblioteca (E2), Ao vivo e pareamento (E3), Vídeo da câmera (E4), Gestos (E5), Registro e checklist (E6).
2. **Conferências que só o real faz:** Realtime e `realtime.send` no projeto real; WebRTC na rede da faculdade e o TURN opcional (F11 do PLA-005); Fonte do OBS 30.2+ (CEF: transparência, `window.obsstudio`, obs-websocket na rede local, Fonte fora da cena no ar, a CSP e o "CSS personalizado" vazio); iPhone e Android (Wake Lock, WASM e worker, `<video>` fora do DOM, bateria de 1 h, Safari 16+); a Vercel (compressão, banda, cabeçalhos, a variável de sistema, a Toolbar dos Previews).
3. **Decisões:** D1–D16 do PLA-004, D1–D14 do PLA-005, D1–D14 do PLA-006, D1–D15 do PLA-007 e os ajustes do DES-001 que cada lista sugere; a mudança da D6 (VER-047), da D2 do PLA-005 (C1) e da D12 do PLA-006 (VER-067); o desvio da D7 do PLA-006 (VER-064); as correções do VER-048 e a piscada do ICE (VER-049/055); as métricas do MediaPipe (F6 do PLA-006); hospedar as fontes no próprio deploy; as pendências antigas (D7 do PLA-002; Passo 3 da Tarefa 8 do PLA-003); os encaminhamentos das revisões da E6 (o `aoVersaoDoEstado` sem remetente; o emoji do gesto no registro, que pede uma coluna nova; o `data:`/`blob:` sem uso em `img-src`/`media-src`; o "CSS personalizado" das Fontes do OBS por hash); a decisão da T5 ("Mostrar mais antigas" desativado aos 500 linhas na tela) e a da T6 (iniciar com pendência mostra uma confirmação com o aviso, sem bloquear). É a mesma lista do Passo 5 acima, mais as decisões das etapas anteriores.
4. **Ajustes de uso real:** o que o ensaio (passo 6 do guia da E6), a conversa de 10 min, a hora de bateria e o iPhone ensinarem, inclusive o limiar provisório da bateria (D8) e os limites do registro (D3); cada um vira item próprio.
5. **Push depois da E6:** a decisão (b) cobre a entrega E1–E6; depois dela (e das correções da revisão final da etapa), cada push volta a pedir autorização (`CLAUDE.md`).
