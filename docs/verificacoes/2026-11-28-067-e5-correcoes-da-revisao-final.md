# VER-067 — E5: correções da revisão final (reconhecedor que não lê, tolerância do segurar, relógio do laço, números na aba e recarga depois do deploy)

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-067 |
| Título | E5, onda de correção da revisão final: quadro de prova antes do "pronto" e `falhou` depois de 20 leituras nulas seguidas (I1/A1); tolerância do segurar pelo período efetivo e laço no relógio monotônico (I2/A2, N1); quadros/s e ms por quadro na aba Ao vivo, com a mudança da D12 (I4); recarga das páginas e Fontes depois do deploy no guia (I3); contrato página ↔ worker tipado dos dois lados (N3) |
| Gravidade | alta (I1/A1: o reconhecimento falhava calado, com o checklist dizendo "pronto") |
| Tipo | correção · comportamento · documentação · decisão (mudança da D12) |
| Data | 2026-11-28 |
| Usuário responsável | TokumoH |
| Status de implementação | implementado (a conferência num celular, num OBS e na Vercel reais continua passo do responsável, **pendente**) |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-067-e5-correcoes-da-revisao-final.md` |
| Arquivos | `src/shared/infra/nucleoDoReconhecedor.ts`, `src/shared/infra/nucleoDoReconhecedor.test.ts`, `src/shared/infra/reconhecedor.worker.ts`, `src/shared/infra/reconhecedorMediapipe.ts`, `src/shared/infra/reconhecedorMediapipe.test.ts`, `src/shared/infra/README.md`, `src/domains/captura/gestos.ts`, `src/domains/captura/reconhecimento.ts`, `src/domains/captura/reconhecimento.test.ts`, `src/domains/captura/falsos.ts`, `src/domains/captura/README.md`, `src/app/useGestos.ts`, `src/app/README.md`, `src/app/telas/CameraNoAr.tsx`, `src/app/telas/CameraNoAr.test.tsx`, `src/app/telas/ObsCameraNoAr.tsx`, `src/app/telas/ObsCameraNoAr.test.tsx`, `src/app/telas/AbaAoVivo.tsx`, `src/app/telas/AbaAoVivo.test.tsx`, `src/app/telas/README.md`, `src/domains/captura/gestos.test.ts`, `supabase/README.md`, `docs/verificacoes/README.md`, este registro (24 arquivos) |

## Problema

A revisão final e independente da E5 (intervalo `c14b8db..86a67b5`, PLA-006 e VER-058 a VER-066) deu **COM ERROS: 0 crítico, 4 importantes, 3 nits**, e recomendou não dar a etapa por concluída antes desta onda (item próprio, como o Passo 3 da Tarefa 9 do [PLA-006](../planos/2026-11-28-e5-gestos.md) manda). Os achados:

1. **I1 = A1 (alta): o reconhecedor que falha em todo quadro ficava "reconhecendo" para sempre, calado.** O núcleo dizia `ok` logo que o `createFromOptions` resolvia, sem provar que o grafo roda. Sem WebGL2 no worker, o delegado CPU carrega, mas todo `recognizeForVideo` lança `TypeError … 'activeTexture'` (rodada `cpu1` da Tarefa 9: 171 erros, 94 de 94 quadros sem leitura, memória do Chromium de 1 633 para 1 831 MB). Cada quadro virava `sem_leitura` → `null`, e o laço tratava `null` como "falha só deste quadro", sem limite: a média não andava (`msPorQuadro` nulo), `lento` nunca disparava. Efeito: a aba marcava o item "Gestos" do checklist como **pronto**, o `/camera` dizia "Gestos: reconhecendo", nenhum gesto disparava e nenhum aviso aparecia. O mesmo caminho pegava qualquer erro persistente do MediaPipe depois do pronto (perda do contexto WebGL, tempo fora de ordem). Prova da revisão no laço real: 120 s com leitura nula → `{"estado":"reconhecendo","quadrosPorSegundo":10,"msPorQuadro":null}`, 1 201 chamadas.
2. **I2 = A2 (média): a tolerância do confirmador usava o período alvo, não o intervalo real.** O laço passava `periodoMs` (100 ou 200 ms) e o confirmador usava `max(300, 2 × periodoMs)`, no máximo 400 ms; com ida e volta de 300 a 400 ms (o laço só para em `lento` com média acima de 400 ms por 10 s), o intervalo real entre leituras passava de 400 ms com frequência e a contagem do segurar recomeçava, com a tela em "reconhecendo". Prova da revisão (150 ensaios, gesto segurado 2 s): 340 ms → 97 %, 370 ms → 62 %, 390 ms → 1 %.
3. **N1 (entra com o A2): o laço usava o relógio de parede** (`Date.now` no `/camera` e no `/obs/camera`); o mesmo instante vai ao confirmador e ao `recognizeForVideo`, que exige tempos crescentes (F8). Um ajuste do relógio para trás (NTP, rede do celular) travava as confirmações até o relógio alcançar a última (prova da revisão: 61,6 s até confirmar depois de um salto de 60 s) e fazia o MediaPipe recusar os quadros (caminho do A1).
4. **I4 (lacuna): o passo 6 do responsável pede os ms por quadro "na aba Ao vivo", e nenhuma tela os mostrava.** O plano se contradizia: a Tarefa 9 (passo 6, item 5, [PLA-006, linha 770](../planos/2026-11-28-e5-gestos.md#L770)) manda anotar os ms por quadro na aba, e a [D12](../planos/2026-11-28-e5-gestos.md#L195) diz que "os números de quadros não aparecem". O dado já viajava validado na presença (`gestos.{quadrosPorSegundo, msPorQuadro}`), e o guia contornava ("nenhuma tela os mostra").
5. **I3 (documentação/operação): o guia não mandava recarregar as páginas abertas depois do deploy da E5.** As versões antiga e nova recusam as mensagens uma da outra (o `lerEstadoNoAr` novo exige `gestosLigados`; o `lerPresenca` antigo recusa a chave `gestos`), e a Fonte do `/obs/palco` fica dias aberta no OBS. Falha segura, mas o passo 6 falharia sem explicação.
6. **N3 (reuso/contrato): o contrato página ↔ worker estava tipado só de um lado.** `nucleoDoReconhecedor.ts` exportava `MensagemParaOWorker` e `MensagemDoWorker`, mas `reconhecedorMediapipe.ts` montava e lia as mensagens sem esses tipos: uma mudança de forma de um lado não quebrava o `tsc` do outro.
7. **N2 (teste instável `obsWebsocket.test.ts > autenticacao`)** fica fora deste item (item próprio, já pendente; ver Riscos).

## Era proposital?

Não, nenhum dos achados de comportamento; em parte, sim, o texto que eles contradizem:

- **A1:** o [VER-063](2026-11-28-063-e5-reconhecedor.md) (rodada 1, N6) decidiu que um erro do worker **depois** do pronto leva a `falhou`, mas que "um erro capturado dentro do worker (o MediaPipe lança num quadro) continua sendo `sem_leitura` → `null`, falha só daquele quadro" (Riscos do VER-063). A premissa era de falhas isoladas; ninguém tinha visto um grafo que lança em **todo** quadro até a rodada `cpu1` do [VER-066](2026-11-28-066-e5-conferencia-e-guia.md) (achado A1, deixado como item próprio por decisão do controlador). A D11 do PLA-006 (GPU e, se a **criação** falhar, CPU; nenhum → `sem_suporte`) supunha que criar = funcionar.
- **A2:** a regra `max(TOLERANCIA_MS, 2 × período atual)` é da D3 (revisão 1, N5), registrada no [VER-058](2026-11-28-058-e5-dominio-gestos.md): ela foi pensada para "um quadro perdido não zera" com o laço **no** período (100 e 200 ms), não com a ida e volta acima do período. O VER-066 mediu 318 a 405 ms por quadro no Chromium *headless* e registrou o A2 como item próprio.
- **N1:** o [VER-065](2026-11-28-065-e5-gestos-nos-dispositivos.md) ligou o laço ao `relogio` da rota (`agora ?? Date.now`), o mesmo do `Revogados` e do "há N s"; não há registro de escolha do relógio de parede para o laço.
- **I4:** a D12 (PLA-006) diz "os números de quadros não aparecem" de propósito (nenhum número da presença na tela), e o [VER-064](2026-11-28-064-e5-interruptor-e-confirmacao.md) copiou a frase no `TEXTO_DA_SITUACAO_DOS_GESTOS`. O próprio plano pede o número na aba no passo 6 da Tarefa 9: contradição do plano, que o VER-066 contornou no guia. **A mudança da D12 é decisão levada ao responsável** (junto das D1–D14 da etapa): a aba passa a mostrar os dois números com `reconhecendo`; o `/camera` e a Fonte do OBS continuam sem números (D10 do PLA-005).
- **I3:** o guia do VER-066 manda aplicar a migração e publicar o build; recarregar as páginas não foi pensado. A forma exata dos leitores **é** proposital (toda mensagem é validada no domínio antes de qualquer efeito) e fica como está.
- **N3:** os tipos foram criados no VER-063 para o worker; a página não os usou por descuido, não por decisão registrada.

## Solução

1. **I1/A1, duas camadas.** (a) **Núcleo:** depois de cada `createFromOptions`, um **quadro de prova** (um `ImageBitmap` vazio de 64×64, criado no worker por `createImageBitmap(new ImageData(64, 64))`, tempo 0) passa pelo `recognizeForVideo`; só se ele não lançar o delegado vale `ok`. Prova que lança, ou quadro de prova que não nasce → `close()` do candidato e o próximo delegado (GPU → CPU); nenhum que prove → `sem_suporte` (o fluxo da D11, que já sugere reconhecer no computador). (b) **Laço:** `NULOS_PARA_FALHAR = 20` leituras `null` **seguidas** = o reconhecedor morreu → `bloquear('falhou')`, com o worker encerrado (o toque, o `gestos_mudaram` e os outros eventos novos tentam de novo com worker novo, que solta a memória do antigo). Uma leitura válida zera a conta; quadro sem vídeo (`fonte` nula) não conta. Com `falhou` (ou `sem_suporte`), o item "Gestos" do checklist fica pendente (`itemDosGestos`: pronto só com `reconhecendo`).
2. **I2/A2:** o laço passa ao confirmador o **período efetivo** `max(período alvo, média do tempo por quadro)`; a tolerância fica `max(300, 2 × período efetivo)`. A D3 continua: um buraco de duas leituras ainda recomeça a contagem, e o intervalo de 3 s entre gestos não muda.
3. **N1:** `relogioDosGestos()` (`performance.now()`, monotônico) em `useGestos.ts`, usado como `agora` do laço nas duas rotas. O `Revogados` e o "há N s" do `/camera` continuam no relógio de parede; o instante do último gesto é levado do relógio do laço para o de parede (`relogio() - Math.max(0, relogioDosGestos() - em)`).
4. **I4:** `linhaDosGestos` na aba: com `reconhecendo`, "Gestos: reconhecendo · 5 quadros/s · 354 ms por quadro" (texto fixo em volta, números da presença já validada, de novo conferidos como finitos e não negativos e arredondados; `null` → sem o número; nada de HTML). Fora de `reconhecendo`, só a frase. O checklist não muda. A 320 px a linha quebra dentro da célula (a mesma regra CSS da linha do vídeo).
5. **I3:** no guia "Gestos (E5)", passo 3, logo depois de publicar o build: recarregar as Fontes do `/obs/palco` e do `/obs/camera` ("Atualizar o cache da página atual" ou reabrir o OBS) e fechar e abrir o `/controle`, o painel e o `/camera`, com o sintoma das versões misturadas e a regra para os próximos deploys (E6). O passo 6 passa a ler os números na aba, e as linhas do "aparelho sem WebGL2" e do "aparelho lento" dizem o que mudou.
6. **N3:** `reconhecedorMediapipe.ts` importa `MensagemParaOWorker` e `MensagemDoWorker` do núcleo **só por `import type`**; as mensagens enviadas são anotadas com o tipo, e os tipos lidos (`pronto`, `falha`, `leitura`, `sem_leitura`), os motivos e os campos da leitura vêm do contrato (`satisfies`).

## Por que esta solução

- **Causa raiz nas duas pontas, sem duplicar regra.** A prova do quadro fecha o caso conhecido (o grafo que não roda já no início) onde ele nasce, no núcleo do worker (Pure Fabrication de infraestrutura), e o limite de nulos no laço do domínio (`captura`, sem dependência de navegador) cobre o que só aparece depois do pronto. Nenhuma das duas sabe da outra; os testes provam cada uma sozinha.
- **20 leituras nulas seguidas:** é uma janela inteira da média (`JANELA_DA_MEDIA`) sem nenhuma leitura, de cerca de 2 s a 10 quadros/s a 4 s a 5 quadros/s; bem abaixo do `TEMPO_LENTO_MS` (10 s) e do prazo de carga (60 s), e muito acima de uma falha isolada (um `postMessage` recusado, um quadro fora da forma). Hoje `null` só nasce de erro (quadro sem mão volta como leitura com gesto `null`), então a regra não pega o caso normal; o teste existente `Sg` (dez nulos seguidos não param o laço) continua passando.
- **Período efetivo pela média do tempo por quadro:** é o dado que o laço já mede (D11), uma linha, e acompanha o intervalo real entre leituras (que é a ida e volta quando ela passa do período). A tolerância em aparelhos rápidos não muda (média abaixo do período → o período alvo), e a D3 continua valendo.
- **`performance.now()` só no laço:** o MediaPipe exige tempos crescentes e o confirmador mede durações; os dois pedem relógio monotônico. Hora de exibição e o `Revogados` (15 min contados pela hora de chegada) continuam no de parede, como o brief pede.
- **Números na aba, e só lá:** o dado já viaja validado e coalescido (no máximo a cada 10 s); mostrá-lo na lista da aba é o que a E6 precisa para medir aparelhos reais sem ferramentas de desenvolvedor, e diagnostica o A1 num aparelho real ("reconhecendo" sem ms por quadro). Texto puro (o React escapa), números conferidos de novo: nenhum caminho de injeção.
- **Guia em vez de afrouxar leitores:** a forma exata é regra de segurança; a falha já é para o lado seguro. Basta o responsável saber recarregar.
- **`import type`:** nenhum código do worker nem do MediaPipe entra na página (o teste `contrato-tipado-dos-dois-lados` lê o arquivo por `?raw`), e o `tsc` passa a quebrar dos dois lados.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Só documentar o A1 (como estava) | o checklist continuaria dizendo "pronto" com o reconhecimento morto |
| Detectar WebGL2 com `getContext('webgl2')` antes de criar | indireto: o que falha é o grafo, e ele pode falhar por outro motivo; a prova do quadro mede o que importa |
| Só a prova do quadro, sem o limite de nulos | não pega o erro que só aparece depois do pronto (contexto WebGL perdido, tempo fora de ordem) |
| Só o limite de nulos, sem a prova | o aparelho sem WebGL2 ficaria 2 a 4 s em "reconhecendo" e depois `falhou` (a frase "toque para tentar de novo"), em vez de `sem_suporte` com a sugestão do computador; e o toque recriaria o worker em laço inútil |
| Limite por tempo sem leitura | duplica o `ESPERA_DO_RECONHECEDOR_MS` com outra semântica; a contagem de leituras seguidas não depende da taxa |
| Subir `TOLERANCIA_MS` fixo (por exemplo, 800 ms) | afrouxa a regra do gesto acidental nos aparelhos rápidos |
| Baixar `MS_PARA_PARAR` para cerca de 250 ms | esconde o defeito e manda para `lento` aparelhos que funcionariam |
| Média dos intervalos entre os `em` consecutivos como período efetivo | inclui o tempo sem vídeo (`fonte` nula) e as falhas, inflando a tolerância depois de uma piscada do vídeo; a média do tempo por quadro só conta leituras válidas e já existe |
| Relógio monotônico também no "há N s" e no `Revogados` | o brief manda manter o relógio de parede onde ele é hora de exibição ou do servidor |
| Números também no `/camera` ou no selo do OBS | a D10 do PLA-005 (nada além do vídeo na Fonte; tela preta no celular) continua; a medida é lida no painel |
| Afrouxar os leitores para aceitar as duas versões | a forma exata é decisão de segurança; a recarga resolve sem abrir brecha |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`src/shared/infra/nucleoDoReconhecedor.ts`](../../src/shared/infra/nucleoDoReconhecedor.ts#L40-L44) | 40–44 | dependência `criarQuadroDeProva` |
| [`src/shared/infra/nucleoDoReconhecedor.ts`](../../src/shared/infra/nucleoDoReconhecedor.ts#L59-L63) | 59–63 | `TEMPO_DA_PROVA = 0` e o porquê (tempos crescentes, F8) |
| [`src/shared/infra/nucleoDoReconhecedor.ts`](../../src/shared/infra/nucleoDoReconhecedor.ts#L98-L102) | 98–102 | passo 5 do comentário do núcleo (o `ok` só depois da prova) |
| [`src/shared/infra/nucleoDoReconhecedor.ts`](../../src/shared/infra/nucleoDoReconhecedor.ts#L177-L228) | 177–228 | `provar`, `fecharReconhecedor` e `criarComDelegado` com a prova (candidato que não prova → `close()` e o próximo; nenhum → `sem_suporte`) |
| [`src/shared/infra/reconhecedor.worker.ts`](../../src/shared/infra/reconhecedor.worker.ts#L28-L29) | 28–29 | o quadro de prova do worker (`createImageBitmap(new ImageData(64, 64))`) |
| [`src/shared/infra/nucleoDoReconhecedor.test.ts`](../../src/shared/infra/nucleoDoReconhecedor.test.ts#L32-L154) | 32–154 | o falso do MediaPipe com reconhecedor por delegado, `provaFalhaEm`, `semQuadroDeProva` e os quadros de prova |
| [`src/shared/infra/nucleoDoReconhecedor.test.ts`](../../src/shared/infra/nucleoDoReconhecedor.test.ts#L264-L316) | 264–316 | `prova-do-quadro-no-inicio` (4); a prova também na ordem de `nucleo-confere-antes-de-usar` (linhas 196–207) |
| [`src/domains/captura/gestos.ts`](../../src/domains/captura/gestos.ts#L20-L23) | 20–23 | a tolerância com o período efetivo (comentário de `TOLERANCIA_MS`) |
| [`src/domains/captura/gestos.ts`](../../src/domains/captura/gestos.ts#L40-L45) | 40–45 | `NULOS_PARA_FALHAR = JANELA_DA_MEDIA` (20) e o porquê |
| [`src/domains/captura/reconhecimento.ts`](../../src/domains/captura/reconhecimento.ts#L64-L65) | 64–65 | `nulosSeguidos` na sessão (zerado na linha 207) |
| [`src/domains/captura/reconhecimento.ts`](../../src/domains/captura/reconhecimento.ts#L83-L87) | 83–87 | o comentário do laço (nulos seguidos e período efetivo) |
| [`src/domains/captura/reconhecimento.ts`](../../src/domains/captura/reconhecimento.ts#L285-L307) | 285–307 | `depoisDoQuadro`: a conta dos nulos (`falhou` na 20ª), o zero na leitura válida e o período efetivo ao confirmador |
| [`src/domains/captura/falsos.ts`](../../src/domains/captura/falsos.ts#L314-L349) | 314–349 | `leituraNulaNoQuadro` e `msNoQuadro` no reconhecedor falso |
| [`src/domains/captura/reconhecimento.test.ts`](../../src/domains/captura/reconhecimento.test.ts#L668-L773) | 668–773 | bloco `revisão final da E5 (VER-067)`: `nulos-seguidos-falham` (3) e `tolerancia-segue-o-real` (5) |
| [`src/app/useGestos.ts`](../../src/app/useGestos.ts#L17) | 17 | o `agora` do laço documentado como monotônico |
| [`src/app/useGestos.ts`](../../src/app/useGestos.ts#L25-L33) | 25–33 | `relogioDosGestos()` (`performance.now()`) |
| [`src/app/telas/CameraNoAr.tsx`](../../src/app/telas/CameraNoAr.tsx#L210-L220) | 210–220 | o laço no `relogioDosGestos`; o instante do último gesto levado ao relógio de parede do "há N s" |
| [`src/app/telas/ObsCameraNoAr.tsx`](../../src/app/telas/ObsCameraNoAr.tsx#L157) | 157 | o laço no `relogioDosGestos` (o `Revogados` continua no `Date.now`, linha 127) |
| [`src/app/telas/CameraNoAr.test.tsx`](../../src/app/telas/CameraNoAr.test.tsx#L788-L792) | 788–792 | o bloco dos gestos falsifica também o `performance` |
| [`src/app/telas/CameraNoAr.test.tsx`](../../src/app/telas/CameraNoAr.test.tsx#L1062-L1091) | 1062–1091 | `relogio-do-laco-monotonico` (2) |
| [`src/app/telas/ObsCameraNoAr.test.tsx`](../../src/app/telas/ObsCameraNoAr.test.tsx#L689-L693) | 689–693 | o bloco dos gestos falsifica também o `performance` |
| [`src/app/telas/ObsCameraNoAr.test.tsx`](../../src/app/telas/ObsCameraNoAr.test.tsx#L837-L851) | 837–851 | `obs-camera-relogio-do-laco-monotonico` |
| [`src/app/telas/AbaAoVivo.tsx`](../../src/app/telas/AbaAoVivo.tsx#L62-L65) | 62–65 | o comentário das frases: a mudança da D12 |
| [`src/app/telas/AbaAoVivo.tsx`](../../src/app/telas/AbaAoVivo.tsx#L85-L113) | 85–113 | `TEXTO_DOS_NUMEROS_DOS_GESTOS`, `numeroDosGestos` e `linhaDosGestos` |
| [`src/app/telas/AbaAoVivo.tsx`](../../src/app/telas/AbaAoVivo.tsx#L469-L474) | 469–474 | comentário da parte 4 da aba |
| [`src/app/telas/AbaAoVivo.tsx`](../../src/app/telas/AbaAoVivo.tsx#L832) | 832 | a linha da lista usa `linhaDosGestos` |
| [`src/app/telas/AbaAoVivo.test.tsx`](../../src/app/telas/AbaAoVivo.test.tsx#L1721-L1722) | 1721–1722 | `situacao-dos-gestos-na-lista` espera os números com `reconhecendo` |
| [`src/app/telas/AbaAoVivo.test.tsx`](../../src/app/telas/AbaAoVivo.test.tsx#L1753-L1793) | 1753–1793 | `aba-mostra-ms-por-quadro` e `numeros-fora-da-forma-nao-aparecem` |
| [`src/shared/infra/reconhecedorMediapipe.ts`](../../src/shared/infra/reconhecedorMediapipe.ts#L3) | 3 | `import type { MensagemDoWorker, MensagemParaOWorker }` do núcleo |
| [`src/shared/infra/reconhecedorMediapipe.ts`](../../src/shared/infra/reconhecedorMediapipe.ts#L9-L33) | 9–33 | tipos derivados do contrato (`MotivoDoWorker`, `TipoDoWorker`, `LeituraRecebida`) e `DO_WORKER` com `satisfies` |
| [`src/shared/infra/reconhecedorMediapipe.ts`](../../src/shared/infra/reconhecedorMediapipe.ts#L138-L145) | 138–145 | `aoMensagem` pelos tipos do contrato |
| [`src/shared/infra/reconhecedorMediapipe.ts`](../../src/shared/infra/reconhecedorMediapipe.ts#L183-L210) | 183–210 | as mensagens `iniciar` e `quadro` anotadas com `MensagemParaOWorker` |
| [`src/shared/infra/reconhecedorMediapipe.test.ts`](../../src/shared/infra/reconhecedorMediapipe.test.ts#L319-L328) | 319–328 | `contrato-tipado-dos-dois-lados` (por `?raw`) |
| [`supabase/README.md`](../../supabase/README.md#L283) | 283 | o guia cita este registro |
| [`supabase/README.md`](../../supabase/README.md#L301-L305) | 301–305 | passo 3: recarregar as Fontes e as páginas depois do deploy, o porquê e o sintoma |
| [`supabase/README.md`](../../supabase/README.md#L315-L318) | 315–318 | passo 6: os números na aba; o aparelho sem WebGL2 e o aparelho lento depois desta correção |
| [`supabase/README.md`](../../supabase/README.md#L369) | 369 | Riscos: A1 e A2 corrigidos aqui |
| [`src/domains/captura/README.md`](../../src/domains/captura/README.md#L70-L76) | 70–76 | `falsos.ts`, `gestos.ts`, `reconhecimento.ts` e `reconhecimento.test.ts` |
| [`src/shared/infra/README.md`](../../src/shared/infra/README.md#L171-L175) | 171–175 | núcleo, teste do núcleo, worker, adaptador e teste do adaptador |
| [`src/app/README.md`](../../src/app/README.md#L73) | 73 | `relogioDosGestos` |
| [`src/app/telas/README.md`](../../src/app/telas/README.md#L72-L82) | 72–82 | `AbaAoVivo` (e teste), `CameraNoAr` (e teste) e `ObsCameraNoAr` (e teste) |
| [`src/domains/captura/gestos.test.ts`](../../src/domains/captura/gestos.test.ts#L58-L62) | 58–62 | `NULOS_PARA_FALHAR` fixado em 20 e a parada antes do `lento` e do prazo de carga a 5 quadros/s (rodada 1 da revisão focada, S1) |
| [`docs/verificacoes/README.md`](README.md) | "Arquivos" e "Onde" | este registro |

## Lógica

```mermaid
flowchart LR
    A[createFromOptions GPU] -->|lança| B[createFromOptions CPU]
    A -->|resolve| P1{quadro de prova<br/>64×64, tempo 0}
    P1 -->|reconhece| OK[pronto]
    P1 -->|lança| C1[close] --> B
    B -->|resolve| P2{quadro de prova}
    B -->|lança| SS[sem_suporte<br/>sugere o computador]
    P2 -->|reconhece| OK
    P2 -->|lança| C2[close] --> SS
    OK --> L[laço: leitura null?]
    L -->|20 seguidas| F[falhou + worker encerrado<br/>evento novo tenta de novo]
    L -->|válida| Z[zera a conta → confirmador<br/>com o período efetivo]
```

| Passo | Antes | Depois |
|---|---|---|
| 1. Criação do reconhecedor | `createFromOptions` resolvido = `ok` | `ok` só depois do quadro de prova reconhecido; prova que lança → `close()` e o próximo delegado; nenhum → `sem_suporte` |
| 2. Leitura `null` no laço | "falha só deste quadro", sem limite | conta as seguidas; a 20ª → `falhou`, worker encerrado; leitura válida zera |
| 3. Checklist "Gestos" com o reconhecedor que não lê | **pronto** ("reconhecendo") | pendente (`sem_suporte` ou `falhou`) |
| 4. Período passado ao confirmador | `periodoMs` (100 ou 200 ms) → tolerância até 400 ms | `max(periodoMs, média do tempo por quadro)` → a 370 ms por quadro, 740 ms |
| 5. Relógio do laço | `Date.now` (parede) | `performance.now()` (monotônico); "há N s" e `Revogados` no de parede |
| 6. Linha dos gestos na aba | "Gestos: reconhecendo" | "Gestos: reconhecendo · 5 quadros/s · 354 ms por quadro" (só com `reconhecendo`) |
| 7. Guia depois do deploy | publicar o build | publicar e recarregar Fontes e páginas, com o sintoma das versões misturadas |
| 8. Mensagens na página | literais sem tipo | `MensagemParaOWorker`/`MensagemDoWorker` do núcleo (`import type`) |

## Exemplo

- **A1 no Chromium 153, sem WebGL2 no worker** (o caso `cpu1` da Tarefa 9, `CPU=1`): **antes** (VER-066, `cpu1.log`): GPU falhou na criação (296 ms), CPU criou (205 ms), 171 erros `activeTexture`, 94 de 94 quadros sem leitura, a aba em "reconhecendo" e a memória do Chromium de 1 633 para 1 831 MB. **Depois** (`cpu-depois.log`): GPU falhou na criação (325 ms), CPU criou (209 ms), o quadro de prova lançou em 2,2 ms com o mesmo `TypeError: Cannot read properties of undefined (reading 'activeTexture')`, o worker foi encerrado, a presença foi a `sem_suporte` (nunca `reconhecendo`), a aba mostrou "Gestos: sem suporte neste aparelho · reconheça no computador", o item "Gestos" do checklist ficou **pendente**, nenhum worker novo em 30 s, o toque no `/camera` mostrou "Gestos: este aparelho não reconhece gestos. Escolha reconhecer no computador.", e a memória ficou estável (1 025 MB antes de ligar, 1 104 depois da falha, 1 097 30 s depois).
- **A1 no laço real** (sonda, `sonda-antes.log` × `sonda-depois.log`; 120 s com leitura nula em todo quadro): antes `{"estado":"reconhecendo","quadrosPorSegundo":10,"msPorQuadro":null}`, 1 201 chamadas, worker aberto; depois `{"estado":"falhou",…}` com 20 chamadas e o worker fechado.
- **A2 no laço real** (sonda: gesto segurado 2 s, ms por quadro = média ± 60 + 15 ms, 150 ensaios por média, gerador determinístico): antes `{"250":"100%","300":"100%","340":"73%","370":"33%","390":"13%"}`; depois `{"250":"100%","300":"100%","340":"100%","370":"100%","390":"100%"}` (a sonda dura 7 s, menos que os 10 s do `lento`; com média acima de 400 ms por 10 s o laço continua indo a `lento`, como a D11 manda).
- **A2 no Chromium com o modelo real** (GPU por software, 308 a 370 ms por quadro no worker, 10 gestos segurados por 2 s pela porta): build anterior (`dist-conf` da Tarefa 9) **9 de 10** confirmados (um ensaio sem confirmação, 356 ms por quadro); build desta correção **10 de 10**, de 1 425 a 2 049 ms até a `rpc`.
- **I4 no Chromium:** a linha da câmera na aba ficou "Gestos: reconhecendo · 5 quadros/s · 359 ms por quadro"; a 320 px, claro e escuro, a linha quebra em 5 linhas dentro da célula (114 px de largura) e a página não rola na horizontal (`scrollWidth` 320).
- **N1** (teste `relogio-do-laco-monotonico`): o relógio de parede volta 60 s depois de um ✌️ confirmado; antes, o 👍 seguinte não confirmava em 3 s; depois, confirma, e os tempos que chegam ao reconhecedor continuam crescentes.

## Verificação

TDD: cada teste novo foi escrito primeiro e visto falhar pelo motivo esperado (saídas em `sdd-e5/fix-final/red-*.txt`, fora do repositório): `reconhecimento.test.ts` 4 falhas (nulos e tolerância a 370/390 ms e "uma leitura não zera"; o "intervalo de 3 s" passou antes, como guarda), `nucleoDoReconhecedor.test.ts` 5, `reconhecedorMediapipe.test.ts` 1, as duas rotas 1 cada (o "há N s" passou antes, como guarda da conversão), `AbaAoVivo.test.tsx` 3.

| # | Abordagem | Comando / método | Resultado |
|---|---|---|---|
| V1 | suíte inteira numa cópia do repositório (node_modules por link), sem cache, e tipos | `npx vitest run --no-cache --no-fsModuleCache`; `npx tsc --noEmit -p .` | 78 arquivos, **3 165 testes** (3 147 + 18), 0 falha; `tsc` 0 |
| V2 | outra abordagem: sondas no laço real do domínio (as da revisão) antes × depois, conferência no Chromium 153 com o modelo real (build de conferência com os ganchos inertes da Tarefa 9, adaptados ao bloco novo), revisão do diff linha a linha | `sonda.test.ts` temporário na cópia (apagado); `CPU=1 PROVA=cpu`, `PROVA=taxa ENSAIOS=10`, `PROVA=taxa ENSAIOS=2` (320 px) com `conferir.cjs` copiado para `sdd-e5/fix-final/` | sondas: A1 e A2 reproduzidos antes e corrigidos depois (Exemplo); Chromium: `cpu-depois` **30/30**, `taxa-depois` **36/36** (10/10), `aba-320` **38/38**; build anterior `taxa-antes` 35/36 (9/10, a asserção nova pega); revisão do diff sem achado |
| Sabotagens | 15 alterações, uma de cada vez, numa cópia (`sab.py`, `--no-cache --no-fsModuleCache`; `sha256sum` da cópia igual antes e depois; `diff -rq` do `src` com o repositório: igual) | ver tabela abaixo | **15 de 15 pegas** |

| Sabotagem | Derruba |
|---|---|
| S1 sem quadro de prova (`ok` logo depois do `createFromOptions`) | 5 testes do núcleo (`prova-do-quadro-no-inicio` ×4 e `nucleo-confere-antes-de-usar`) |
| S2 prova que falha não fecha o candidato | 3 de `prova-do-quadro-no-inicio` |
| S3 sem o limite de nulos seguidos | `nulos-seguidos-falham` (leitura nula em todo quadro) |
| S4 leitura válida não zera a conta | `nulos-seguidos-falham` (uma leitura válida zera) |
| S5 confirmador volta ao período alvo | `tolerancia-segue-o-real` (370, 390 e "uma leitura não zera") |
| S6 `/camera` com o laço no relógio de parede | `relogio-do-laco-monotonico` (relógio voltando) |
| S7 `/obs/camera` com o laço no relógio de parede | `obs-camera-relogio-do-laco-monotonico` |
| S8 "há N s" sem levar o instante ao relógio de parede | `ultimo-gesto-ha-n-segundos` e `relogio-do-laco-monotonico` ("há N s") |
| S9 aba sem os números | `situacao-dos-gestos-na-lista` e `aba-mostra-ms-por-quadro` |
| S10 número sem a conferência de finito e não negativo | `numeros-fora-da-forma-nao-aparecem` |
| S11 números também fora de `reconhecendo` | `aba-mostra-ms-por-quadro` |
| S12 adaptador com tipos locais no lugar do `import type` | `contrato-tipado-dos-dois-lados` |
| T1 contrato muda de um lado (`em` → `tempo` no núcleo) | `tsc`: erro em `reconhecedorMediapipe.ts` (209) |
| T2 tipo de mensagem renomeado (`sem_leitura` → `nenhuma_leitura`) | `tsc`: erros no núcleo e em `reconhecedorMediapipe.ts` (33) |
| T3 worker sem o quadro de prova | `tsc`: `criarQuadroDeProva` obrigatória em `reconhecedor.worker.ts` |

Checagens do repositório e o `npm run check` final: ver a última linha desta seção (rodado como último ato, sobre exatamente o conteúdo deste item).

**Revisão focada da onda (rodada 1):** REPROVADO com 0 bloqueador, 1 should-fix de teste e 3 nits; código das cinco correções conferido sem achado (9 arquivos de teste, 380/380; `tsc` 0; das 4 sabotagens do revisor, SR1 e SR4 pegas, SR2 e SR3 não pegas).
- **S1 (teste):** `NULOS_PARA_FALHAR` não estava fixado (SR3, `NULOS_PARA_FALHAR = 1000`, passava em toda a pasta `captura`). Correção: `gestos.test.ts` fixa 20 e exige `NULOS_PARA_FALHAR × (1000 / QUADROS_REDUZIDOS) < TEMPO_LENTO_MS` (e < `ESPERA_DO_RECONHECEDOR_MS`). Sabotagem SR3 repetida na cópia (`--no-cache --no-fsModuleCache`, restaurada, `diff -rq` do `src` igual): **pega** (`constantes > valores do plano (D3, D11)`; 1 falha em 310). Pela decisão (a) do responsável (teste a mais, sem tocar comportamento nem enfraquecer teste): correção + reconferência pontual, sem refazer a dupla verificação inteira.
- **N1:** registrado nos Riscos (parada longa puxa a média por até 20 leituras), com os números do relatório; teste opcional não feito.
- **N2:** seis âncoras que começavam ou terminavam em linha em branco acertadas (nucleoDoReconhecedor.test 264–316, reconhecimento.test 668–773, CameraNoAr.test 1062–1091, ObsCameraNoAr.test 837–851, AbaAoVivo.test 1753–1793, AbaAoVivo.tsx 85–113).
- **N3:** a fórmula da Solução 3 com o `Math.max(0, …)` do código.
- Reconferência pontual: testes de `src/domains/captura` (310/310), `check-docs` e `check-doc-secrets` com 0 erros, e o `npm run check` completo por último (linha abaixo).

Nits corrigidos (não zeram a contagem): N1, N2 e N3 da rodada 1 da revisão focada (acima).

`npm run check` (último ato): 0 erros — `typecheck`, `npm test` (3 165), `check-docs`, `check-doc-secrets`, `rpc:grants-check`, `data-api:check` e `check-deps-audit`.

## Riscos

- **Num aparelho real, nada disto foi visto.** O Chromium *headless* e as sondas mostram o caso sem WebGL2 e a taxa a 308–370 ms por quadro; o iPhone (F12, F13), um Android lento, o CEF do OBS (F18) e a Vercel (F14, F17) continuam nos passos 3 a 7 do guia, do responsável.
- **O quadro de prova soma tempo à carga:** no Chromium com GPU por software, a prova levou 3,2 s (o primeiro quadro paga a compilação dos *shaders*; antes, esse custo caía no primeiro quadro real). A carga total foi de 4,2 s, dentro dos 60 s da D11. Num celular, anotar no passo 6.
- **Um quadro vazio pode não exercitar tudo:** a prova roda o detector de palma sobre pixels zerados (sem mão, o resto do grafo não roda). Um erro que só aparece com mão detectada ainda chega ao limite de 20 nulos seguidos (`falhou`).
- **O limite de nulos depende de `null` só nascer de erro:** se uma mudança futura do adaptador passar a devolver `null` para "sem mão", a regra dispararia; o teste `Sg` e o comentário de `NULOS_PARA_FALHAR` registram a premissa.
- **Uma parada longa puxa a média por até 20 leituras** (rodada 1 da revisão focada, N1): o período efetivo usa a média dos últimos 20 tempos por quadro, então um tempo fora da curva a alarga enquanto estiver na janela. Num aparelho a 100 ms por quadro, uma ida e volta de cerca de 2,5 s já leva o período efetivo a cerca de 200 ms (tolerância de 400 ms); uma de cerca de 6,5 s leva a tolerância a cerca de 800 ms. O efeito é limitado: a própria parada já recomeça a contagem do segurar (o buraco dela passa da tolerância da leitura seguinte), a janela esquece o tempo fora da curva em 20 leituras (2 a 4 s), o segurar de 1 s e o intervalo de 3 s continuam valendo, e o banco e o palco repetem o intervalo de 2,5 s; o pior caso é um quadro perdido a mais tolerado nesses poucos segundos. Nenhum teste distingue média de máximo (a sabotagem SR2 da revisão não foi pega); o teste foi deixado de fora por ser opcional.
- **A tolerância maior num aparelho lento:** a 390 ms por quadro, um buraco de até 780 ms entre leituras com o gesto não recomeça a contagem; é o equivalente a um quadro perdido nesse aparelho (a D3: duas leituras perdidas recomeçam).
- **Mudança da D12 aguarda o responsável:** os números na aba vão para a lista das decisões da etapa (D1–D14 do PLA-006). Se ele recusar, sai a linha nova (`linhaDosGestos`) e o passo 6 volta ao contorno.
- **Versões misturadas depois do deploy** continuam possíveis se o responsável não recarregar; o guia agora explica o sintoma. A mesma regra vale para os deploys da E6.
- **N2 fora deste item:** `obsWebsocket.test.ts > autenticacao` segue instável (duas ocorrências registradas, E4 T6 e E5 T6); item próprio antes da E6.
- O número de linhas ancoradas por registros antigos não diminuiu em nenhum arquivo (só acréscimos); as âncoras antigas apontam para os mesmos tamanhos mínimos (o `check-docs` confere).
