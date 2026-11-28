# VER-075 — E6, Tarefa 6: checklist completo na aba Ao vivo, versão nas telas, resumo do ensaio copiável e um aviso por vez

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-075 |
| Título | E6, Tarefa 6: checklist completo (marcações, resumo "Tudo pronto"/"N pendências", itens novos da D8, "Conferir agora"), sonda do projeto só na aba (D15), versão do app nas telas e no `/controle` (D7), "Copiar resumo do ensaio" (D9), início com pendência que pede confirmação sem bloquear (D8) e uma região de aviso no `PainelDeComandos` (D11; VER-064, N1) |
| Gravidade | média |
| Tipo | implementação · interface |
| Data | 2026-11-28 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-075-e6-checklist-e-versao-nas-telas.md` |
| Arquivos | `src/app/useAoVivo.ts`, `src/app/telas/AbaAoVivo.tsx`, `src/app/telas/AbaAoVivo.test.tsx`, `src/app/telas/Controle.tsx`, `src/app/telas/Controle.test.tsx`, `src/app/telas/PalcoNoAr.tsx`, `src/app/telas/PalcoNoAr.test.tsx`, `src/app/telas/CameraNoAr.tsx`, `src/app/telas/CameraNoAr.test.tsx`, `src/app/telas/ObsCameraNoAr.tsx`, `src/app/telas/ObsCameraNoAr.test.tsx`, `src/app/telas/RegistroDeAcoes.tsx`, `src/shared/ui/PainelDeComandos.tsx`, `src/shared/ui/PainelDeComandos.test.tsx` (novo), `src/domains/aovivo/checklist.ts`, `src/shared/styles/base.css`, `src/app/README.md`, `src/app/telas/README.md`, `src/shared/ui/README.md`, `src/shared/styles/README.md`, `src/domains/aovivo/README.md`, `docs/verificacoes/README.md`, este registro (23 arquivos) |

## Problema

Depois das Tarefas 1 a 5 ([VER-070](2026-11-28-070-e6-banco-do-registro.md) a [VER-074](2026-11-28-074-e6-registro-nas-abas.md)), o domínio já tinha as regras do checklist, a versão e o resumo do ensaio (`aovivo/checklist.ts`, VER-072) e os adaptadores já entregavam as alças `aoVersoes` e `aoVersaoDoEstado` (VER-073), mas nenhuma tela as usava:

- o checklist da aba Ao vivo continuava o mínimo da E3: os itens fixos eram só texto (nada a marcar), não havia resumo, nem os itens "Projeto do Supabase acordado", "Cenas cadastradas existem no OBS", "Todos os aparelhos na versão do painel" e "Bateria do celular de gravação" (DES-001 §10.4; PLA-007, D8);
- o projeto acordado precisa de uma fonte de frescor que não dependa de alguém mexer na tela, sem consultar de tempos em tempos no `/controle` dos celulares (D15);
- depois de um deploy, uma página antiga não avisava nada (VER-067, I3; D7): nem a aba, nem o `/controle`, nem as Fontes do OBS mostravam a versão;
- o resumo do ensaio (D9) não tinha botão; e o `PainelDeComandos` tinha duas regiões de aviso (`role="alert"`), a do envio e a do interruptor (VER-064, N1), que podiam aparecer juntas com frases contraditórias.

## Era proposital?

Sim, era o corte do plano: o [PLA-007](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md), Tarefa 6 (linhas 529–541), junta aqui as telas das decisões D7, D8, D9, D11 e D15; as Tarefas 3 e 4 entregaram só o domínio e os adaptadores. Encaminhamentos das revisões anteriores, todos atendidos: o item da versão conta por `aoVersoes`, que já não traz membro nem versão nula (revisões da T3 e da T4); o `RegistroDeAcoes` da T5 já chamava `aoResponder` e ficou para esta tarefa ligá-lo ao `marcarResposta()` (VER-074, Riscos); a versão do palco no `/controle` vem do hook (`versaoDoPalco`, revisão 3, R2-N2); os testes do `Controle.test.tsx` para a região única (revisão 1, N4).

## Solução

1. **`useAoVivo`** ganha `ultimaRespostaEm` (instante da última resposta com sucesso da `consultar()`, da sonda ou de `marcarResposta()`), `marcarResposta()`, `conferirProjeto()` e `versaoDoPalco` (pela `aoVersaoDoEstado` do `:estado` que o hook já abre; zerado na troca de episódio, como o `estadoNoAr`). A opção `sondarProjeto` (só a aba passa) liga a **sonda**: lê só `episodioAtivo()` a cada `CONSULTA_DO_PROJETO_MS` (20 s), uma por vez (a próxima só depois da resposta), só com `document.visibilityState === 'visible'`; com sucesso só renova o frescor (sem `setCarga`, sem `reavaliar()`, sem recuo, sem cancelar a `consultar()`); com falha não faz nada. `conferirProjeto()` dispara a mesma sonda e reaproveita a pendente.
2. **Aba Ao vivo**: os 4 itens fixos viram marcações (`checkbox` no `label`, alvo de 44 px), na memória da aba e zeradas na troca de episódio; os 4 itens novos entram depois dos de antes; o resumo no topo ("Tudo pronto" só com todo automático pronto e todo fixo marcado; senão "N pendências"); tique de `TIQUE_DO_CHECKLIST_MS` (5 s); "Conferir agora"; a versão do painel; a frase "versão diferente do painel: recarregue esta página" na linha do aparelho; "Copiar resumo do ensaio" (texto de `resumoDoEnsaio`; sem área de transferência ou com ela negada, "Copie o texto abaixo." e um `textarea` só de leitura); o `aoResponder` do registro ligado ao `marcarResposta` e um `aoMudarEntradas` novo no `RegistroDeAcoes` para a contagem das ações.
3. **Início com pendência**: a confirmação do início continua citando o título e, com pendência, acrescenta "Há N pendências no checklist. Iniciar mesmo assim?" com o botão "Iniciar mesmo assim" (avisa, não bloqueia); sem pendência, a confirmação de sempre ("Confirmar início").
4. **`/controle`**: "O palco está em outra versão do app: recarregue a Fonte do palco ou esta página." quando o `versaoDoPalco` difere da versão desta página; o `/controle` não passa `sondarProjeto`.
5. **Fontes e `/camera`**: `fraseDaVersao` (nova em `checklist.ts`) no selo da tecla `s` do `/obs/palco` e do `/obs/camera` (a mesma guarda de saída da rota) e no status de 3 s do toque no `/camera`.
6. **`PainelDeComandos`**: uma região de aviso só; o `InterruptorDosGestos` avisa por `aoAviso(texto | null)` e não desenha `Mensagem`; a ação mais recente substitui o texto da anterior; o `null` do interruptor apaga só a frase dele.

## Por que esta solução

- A sonda separada segue a D15 à letra: a `consultar()` faria 5 chamadas, cargas novas e `reavaliar()`; a sonda faz uma linha e não muda o que a tela mostra (teste `sonda-so-le-o-episodio`, também no hook: a carga continua o mesmo objeto).
- O frescor vem do hook, e o item é avaliado com `max(relógio do tique, última resposta)`: logo depois de uma resposta, a idade é 0 (sem "resposta no futuro" entre dois tiques).
- O estado do aviso subir para o painel (D11) faz o `/controle` e a aba ganharem a correção juntos (os dois usam o mesmo componente).
- A frase da versão mora no domínio (`checklist.ts`, junto de `lerVersao`): as rotas de dispositivo simulam `../versao` nos testes, e uma função nova ali quebraria esses `vi.mock`.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Sonda pela `consultar()` | 5 chamadas, novas renderizações, recuo e `reavaliar()` a cada falha (D15); sabotagem s05 |
| Sonda também no `/controle` | consultas nos celulares das apresentadoras (D15, DES-001 §3); sabotagem s08 |
| Contar a versão pelas presenças válidas | a página antiga não veria o aparelho de forma nova (D7, R1-I2); sabotagem s09 |
| Bloquear o início com pendência | um item desconhecido impediria o programa (D8) |
| Tirar a confirmação do título quando não há pendência ("chama direto" ao pé da letra) | desfaria a confirmação da E3 (PLA-004, D7); "direto" lido como "sem o passo das pendências" (Riscos) |
| Duas regiões de aviso | frases contraditórias juntas (VER-064, N1); sabotagem s03 |
| Guardar as marcações no navegador ou no banco | a D8 pede só a memória da aba |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`src/app/useAoVivo.ts`](../../src/app/useAoVivo.ts#L67-L82) | 5, 67–82, 154–158, 171–172, 197, 283, 304–310, 370–424, 443–446 | campos novos de `AoVivo`, opção `sondarProjeto`, frescor na `consultar()`, `versaoDoPalco`, a sonda |
| [`src/app/telas/AbaAoVivo.tsx`](../../src/app/telas/AbaAoVivo.tsx#L809-L849) | 8–9, 28, 524–536, 599–610, 809–849, 906, 1008–1024, 1088, 1098–1099, 1190–1195, 1311–1389, 1444–1458 | estado do checklist, itens novos, resumo, linha da versão, `pendencias` na Seção Episódio, `ChecklistDoAoVivo` reescrito, `TEXTO_DO_CHECKLIST_COMPLETO` no fim |
| [`src/app/telas/Controle.tsx`](../../src/app/telas/Controle.tsx#L67-L69) | 13, 26–27, 67–69, 79–80 | `palcoEmOutraVersao`, em `status` (revisão N1) |
| [`src/shared/ui/PainelDeComandos.tsx`](../../src/shared/ui/PainelDeComandos.tsx#L329-L335) | 1, 171–172, 180, 187–203, 229, 329–335, 387–395 | região única; `aoAviso` |
| [`src/app/telas/PalcoNoAr.tsx`](../../src/app/telas/PalcoNoAr.tsx#L698-L699), [`ObsCameraNoAr.tsx`](../../src/app/telas/ObsCameraNoAr.tsx#L404-L405), [`CameraNoAr.tsx`](../../src/app/telas/CameraNoAr.tsx#L531-L532) | importações e 2 linhas cada | a versão no selo e no status |
| [`src/app/telas/RegistroDeAcoes.tsx`](../../src/app/telas/RegistroDeAcoes.tsx#L162-L165) | 71–72, 142, 158–165 | `aoMudarEntradas` |
| [`src/domains/aovivo/checklist.ts`](../../src/domains/aovivo/checklist.ts#L229-L237) | 229–237 | `fraseDaVersao` |
| [`src/shared/styles/base.css`](../../src/shared/styles/base.css#L605-L623) | 605–623 | classes do checklist, do resumo e da versão |
| testes | — | `AbaAoVivo.test.tsx` +13 (e rótulo "Iniciar mesmo assim" em 9 cliques; `checklist-itens` confere os 9 itens de antes e os 4 novos; `revogado-na-presenca-nao-conta` exclui projeto e versão da conta); `Controle.test.tsx` +3; `PalcoNoAr`, `ObsCameraNoAr`, `CameraNoAr` +1 cada (e a versão esperada no status do toque em 2 testes do `/camera`); `PainelDeComandos.test.tsx` novo (2) |
| READMEs | — | `src/app/`, `src/app/telas/`, `src/shared/ui/` (arquivo novo), `src/shared/styles/`, `src/domains/aovivo/`, `docs/verificacoes/` |

**Âncoras antigas (nenhum arquivo encolheu):** `useAoVivo.ts` 356→448 (+1 depois da L4; +16 depois da L65; +5 depois da L136; +2 depois da L148; +1 depois das L172 e L257; +7 depois da L277; +55 depois da L336; +4 depois da L354: L12–L18 → L13–L19, L55–L65 → L56–L66, L137 → L159, L246–L266 → L271–L292); `AbaAoVivo.tsx` 1266→1458 (+2 depois da L7, +1 depois da L25, a L521 vira 13 linhas, +12 depois da L583, +41 depois da L781, e o `ChecklistDoAoVivo` reescrito; as props do interruptor na Seção Comandos, citadas pelo VER-064, estão hoje nas L1435–L1437); `Controle.tsx` 125→133 (+1 depois da L12, +2 depois da L24, +3 depois da L63, +2 depois da L72: L85–L87 do VER-064 → L93–L95); `PainelDeComandos.tsx` 405→430 (L273–L370 → L285–L395: +12 antes do componente; o `<InterruptorDosGestos …/>` de uma linha, L370, virou as L387–L394); `PalcoNoAr.tsx` 729→732 (+1 depois da L2; +2 depois da L696); `CameraNoAr.tsx` 532→536 e `ObsCameraNoAr.tsx` 406→410 (+1 depois da L2 e da L16/L15); `RegistroDeAcoes.tsx` 335→341; `checklist.ts` e `base.css` só no fim; `AbaAoVivo.test.tsx` 1900→2347 (+4 no topo; as L1844–L1900 do VER-074 → L1850–L1906, e o bloco novo no fim); `CameraNoAr.test.tsx` +1 depois da L8; `Controle.test.tsx`, `PalcoNoAr.test.tsx`, `ObsCameraNoAr.test.tsx` só no fim; READMEs com linhas acrescentadas no fim de células e itens (telas/README +1 em "Verificação", shared/ui/README +1 em "Onde", styles/README +1 em "Verificação").

## Lógica

```mermaid
flowchart LR
    C[consultar] -->|sucesso| F[ultimaRespostaEm]
    S[sonda 20 s, visível, uma por vez] -->|sucesso| F
    B[Conferir agora] --> S
    R[RegistroDeAcoes aoResponder] --> F
    T[tique 5 s] --> I[itemDoProjeto]
    F --> I
    V[aoVersoes] --> IV[itemDaVersao + frase na linha]
    I --> RES[resumoDoChecklist]
    IV --> RES
    M[marcações] --> RES
    RES --> E[Iniciar: com pendência pede confirmação]
```

Antes: checklist só leitura, nenhuma versão nas telas, dois avisos no painel. Depois: resumo e marcações; frescor pelo hook; versão pela alça tolerante na aba e no `/controle`; versão no selo das Fontes e no status do `/camera`; uma região no painel.

## Exemplo

Aba aberta e visível, sondas respondendo: o item do projeto fica pronto nos 60 tiques de 5 min (`projeto-se-mantem-pronto`). Sondas falhando depois da resposta de 300 s: aos 330 s ainda pronto, aos 334,999 s pronto, no tique de 335 s pendente. "Conferir agora" duas vezes com a sonda pendente: 1 chamada; a sonda de 340 s reaproveita a pendente. Em 5 min, `episodioAtivo()` 15 vezes (a cada 20 s) e as quatro listas 0 vezes. No `/controle`, 5 min abertos: 1 chamada (a da abertura).

## Verificação

- **TDD:** os testes novos rodados contra uma cópia de `HEAD` (`git archive`) com os arquivos de teste novos: 39 falham (`sdd-e6/t6/head`); `controle-sem-consulta-periodica` e o segundo teste do `PainelDeComandos.test.tsx` passam em `HEAD` (guardas de regressão), e as sabotagens s08 e s19 os derrubam.
- **Testes:** `npx vitest run`: 83 arquivos, 3469 testes (eram 3448); `src/app/telas` 14 arquivos e 519 testes (520 depois da revisão); `src/shared/ui` 1 arquivo e 2 testes.
- **Sabotagens** (cópia em `sdd-e6/t6/copia`, `npx vitest run --no-cache --no-fsModuleCache`; `sha256sum` de `src/`, `supabase/` e `vite.config.ts` igual antes e depois; `diff -rq` da cópia com o repositório: só os READMEs editados depois de copiar): **28/28 pegas**. s01 resumo sem as marcações → `checklist-pronto-so-com-marcacoes`; s02 iniciar sem confirmar → `iniciar-com-pendencia-confirma` (+8 do início); s03 duas `Mensagem` → `um-aviso-por-vez` (aba e componente); s04 sem a sonda → `projeto-se-mantem-pronto` (+4); s05 sonda pela `consultar()` → `sonda-so-le-o-episodio` (+4); s06 `reavaliar()` na falha → `sonda-falha-nao-reavalia`; s07 sonda com a página escondida → `sonda-parada-escondida`; s08 `sondarProjeto` no `/controle` → `controle-sem-consulta-periodica`; s09 só presenças válidas → `versao-de-presenca-recusada-na-aba`; s10 versão do palco fora do selo → `versao-no-selo` (+24 do palco); s11 rótulo no resumo (aba) → `resumo-do-ensaio`; s11b rótulo no resumo (domínio) → `resumo-sem-dado-pessoal` (T3) e `resumo-do-ensaio` (domínio); s12 versão do palco sem zerar → `versao-diferente-avisa`; s13 versão pelo estado no ar → `versao-diferente-avisa`; s14 `aoResponder` desligado → `projeto-se-mantem-pronto`; s15 sonda sem reaproveitar a pendente → `projeto-se-mantem-pronto`; s16 marcações sem zerar → `itens-fixos-marcaveis`; s17 `textarea` sem `readOnly` → `resumo-do-ensaio`; s18 botão escondido sem área de transferência → `resumo-do-ensaio`; s19 o `null` do interruptor apaga tudo → `um-aviso-por-vez` (`/controle`); s20 versão sempre no `/camera` → `versao-no-status` (+17); s21 versão do `/obs/camera` fora do selo → `versao-no-selo` (+21); s22 sem o tique → `projeto-se-mantem-pronto`, `checklist-itens-novos`; s23 marcação sem 44 px → `checklist-sem-estouro`; s24 registro sem `aoMudarEntradas` → `resumo-do-ensaio`; s25 resumo pronto com automático pendente → `checklist-pronto-so-com-marcacoes`; s26 sonda viva depois de desmontar → `sonda-parada-escondida`; s27 linha sem a frase da versão → `checklist-itens-novos` (+5).
- **Medida a 320 px** (Chrome for Testing 153 headless, `iframe` de 320 px, `tokens.css` e `base.css` reais, marcação do `AbaAoVivo` por `renderToStaticMarkup` mais o `textarea` do resumo, a confirmação com pendências e uma linha com a versão diferente): claro e escuro `scrollWidth = clientWidth = 320`; nada fora da largura além das células da tabela de dispositivos, que rolam dentro do `.tabela-rolavel` como antes; marcações com 84, 337, 168 e 140 px de altura (todas ≥ 44); "Conferir agora" e "Copiar resumo do ensaio" com 44 px; `textarea` de 218 px dentro do cartão de 280; contraste do resumo 13,0:1 (claro) e 11,9:1 (escuro); da versão 5,6:1 e 7,3:1. Arquivos `sdd-e6/t6/checklist-320-{light,dark}.{html,png}`.
- **Varreduras:** nenhum `innerHTML`, `dangerouslySetInnerHTML` ou `console` novo no código; nenhuma espera por voltas fixas nos testes novos (só `ateQue` com condição ou o relógio falso até o instante exato).
- **Revisão independente da T6** (`sdd-e6/rev-t6/relatorio.txt`): spec ✅, qualidade aprovada, 5 nits. Correção: **N1** a frase "O palco está em outra versão do app…" no `/controle` passa a `role="status"` (`Mensagem tom="info"`): nunca dois `role="alert"` juntos; teste novo `versao-e-erro-de-envio` (erro do envio e a frase ao mesmo tempo: um só `alert`, a frase em `status`) e `versao-diferente-avisa` espera `status`. **N3** o item da versão conta uma vez por sessão (os valores de `versaoDaSessao`, a mesma chave da frase na linha), não por entrada de presença; `versao-de-presenca-recusada-na-aba` ganhou o caso de um aparelho com duas entradas (conta 1) e as duas esperas desse teste passaram a partir de um estado em que a condição ainda é falsa (antes, a primeira sabotagem s28 passava pela espera satisfeita pelo estado anterior). **N2** nos Riscos, encaminhado à revisão final. **N4** já registrado (sem ação). **N5** escolhido o mais simples: a classe `status-da-camera--versao` saiu do `CameraNoAr.tsx` (a mesma linha 532, que fica só com `status-da-camera`; nada encolhe nem desloca). Sabotagens novas: s28 (contar por entrada de presença) → `versao-de-presenca-recusada-na-aba`; s29 (a frase como `alert`) → `versao-e-erro-de-envio`. Rodada final das sabotagens numa cópia renovada: **30/30 pegas**, `sha256sum` igual antes e depois, `diff -rq` da cópia com o repositório sem diferença. Testes: 83 arquivos, 3470.
- **Dupla verificação:** V1 = testes + TDD + sabotagens (limpa depois dos ajustes de teste da própria rodada); V2 = varreduras, medida e `npm run check` (limpa). As rodadas de revisão independente são do agente principal.

**Revisão focada da correção:** aprovada; 0 críticos, 0 importantes; s28 e s29 caem; 876 testes nos diretórios tocados. Nit D1 (três números da linha "Âncoras antigas") corrigido; reconferência pontual: `check-docs` e `check-doc-secrets`.

## Riscos

- "Sem pendência, chama direto" (brief) foi lido como "sem o passo das pendências": a confirmação do título da E3 continua. Decisão para o responsável.
- O `aoVersaoDoEstado` não traz o remetente (revisão da T6, N2): a versão de um estado de um palco revogado que ainda publica (nos 15 min do `Revogados`, só quem perdeu o aviso de revogação) acenderia a frase no `/controle`, e a versão alternaria com a do palco novo; o efeito é só o aviso falso. Encaminhado à revisão final da etapa: a correção barata é passar o remetente que o `alca.aoBroadcast` já entrega (`canalSupabase.ts`) pela alça e filtrar por `Revogados` no `useAoVivo` (muda a porta da T4, item próprio).
- A regra `.interruptor-dos-gestos > .mensagem` ficou sem uso e não foi apagada (âncoras do VER-064).
- Um painel esquecido aberto e visível mantém o projeto acordado (cerca de 3 `rpc` por minuto; D15, efeito colateral, não objetivo).
- O deploy da E6 ainda mistura versões em silêncio (limite da D7): as páginas da E5 não têm a versão.
- Medidas de leitor de tela real e zoom de 200 % ficam para a Tarefa 8; a medida acima é do componente com o CSS real, sem a aba inteira montada no navegador.
