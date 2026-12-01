# VER-073 — E6, Tarefa 4: adaptadores do registro (as duas `rpc`), cenas ausentes no executor e a versão do build

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-073 |
| Título | E6, Tarefa 4: o palco grava o registro só pela `rpc('registrar_acao')` (sem `insert` direto e sem `teste`), o painel lê pela `rpc('registro_do_episodio')` com a página `{ entradas, cursor, cheia }`, o executor do OBS conta as cenas cadastradas que faltam no OBS, a versão do build entra pelo `define` do Vite e as portas ganham as alças `aoVersoes`/`aoVersaoDoEstado` com a versão das mensagens que o leitor estrito recusa |
| Gravidade | média |
| Tipo | implementação · segurança |
| Data | 2026-11-28 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-073-e6-adaptadores-do-registro.md` |
| Arquivos | `src/shared/infra/aoVivoSupabase.ts`, `src/shared/infra/aoVivoSupabase.test.ts`, `src/shared/infra/canalSupabase.ts`, `src/shared/infra/canalSupabase.test.ts`, `src/shared/infra/README.md`, `src/domains/aovivo/portas.ts`, `src/domains/aovivo/comandos.ts`, `src/domains/aovivo/comandos.test.ts`, `src/domains/aovivo/palco.ts`, `src/domains/aovivo/palco.test.ts`, `src/domains/aovivo/registro.ts`, `src/domains/aovivo/registro.test.ts`, `src/domains/aovivo/README.md`, `src/domains/obs/executor.ts`, `src/domains/obs/executor.test.ts`, `src/domains/obs/README.md`, `src/domains/README.md`, `vite.config.ts`, `src/app/versao.ts` (novo), `src/app/useDispositivo.ts`, `src/app/useDispositivo.test.ts` (novo), `src/app/servicos.ts`, `src/app/servicos.test.ts`, `src/app/servicosFalsos.ts`, `src/app/servicosFalsos.test.ts`, `src/app/implantacao.test.ts`, `src/app/README.md`, `src/app/telas/PalcoNoAr.tsx`, `src/app/telas/PalcoNoAr.test.tsx`, `src/app/telas/CameraNoAr.tsx`, `src/app/telas/ObsCameraNoAr.tsx`, `src/app/telas/CameraNoAr.test.tsx`, `src/app/telas/ObsCameraNoAr.test.tsx`, `src/app/telas/TelaDeDispositivo.test.tsx`, `src/app/telas/Controle.test.tsx`, `src/app/telas/Painel.test.tsx`, `src/app/telas/AbaAoVivo.test.tsx`, `src/app/telas/README.md`, `docs/verificacoes/README.md`, este registro |

## Problema

Depois das Tarefas 1 a 3 da E6 ([VER-070](2026-11-28-070-e6-banco-do-registro.md), [VER-071](2026-11-28-071-e6-dominio-do-registro.md), [VER-072](2026-11-28-072-e6-dominio-do-checklist.md)), o banco já tem as duas funções do registro e o domínio já sabe ler uma linha, montar o checklist e reconhecer a versão, mas nada liga uma coisa à outra:

- **o palco ainda grava pelo `insert` direto** em `registro_acoes`, com `teste` decidido pelo cliente. Desde a nona migração (VER-070) o banco **não aceita mais** esse `insert` (`revoke insert` e `drop policy`): com o deploy da migração, toda linha do registro seria recusada em silêncio (a falha não bloqueia a ação, D9 do PLA-004), e o histórico ficaria vazio;
- **nada lê** `registro_do_episodio`: a porta `LeitorDoRegistro` da Tarefa 2 não tem adaptador, e a forma dela (`EntradaDoRegistro[]` já filtradas) apagava duas informações (revisão da T2, I1): uma linha fora da forma no fim de uma página de 50 faria a tela achar que acabou (escondendo "Mostrar mais antigas") e o cursor tirado das entradas filtradas recuaria;
- **`cenasAusentes` é sempre `null`** (valor neutro da Tarefa 3): o item "Cenas cadastradas existem no OBS" do checklist ficaria pendente para sempre;
- **a versão é sempre `local`** nas três rotas de dispositivo e no estado no ar, e a tela nunca vê a versão de uma mensagem recusada (o adaptador só entrega o que passa pelo leitor estrito), então o aviso "outra versão do app" da D7 não teria de onde vir.

## Era proposital?

Sim, era o corte do plano. O [PLA-007](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md) põe na Tarefa 4 os adaptadores: a troca do `insert` pela `rpc` **junto** com a saída do `teste` da `LinhaDoRegistro` (revisão 2, R1-I4: as duas mudanças andam no mesmo commit, para nenhuma branch publicada mandar uma linha que o banco recusa), as alças de versão nas portas (revisão 2, R1-I2), o leitor tolerante antes do estrito (D7, revisão 1, I7), o `define` sem `process.env` direto (revisão 1, I8) e o `cenasAusentes` calculado pelo executor (D8). Os encaminhamentos das revisões anteriores também caem aqui: o cursor em texto do PostgREST (revisão da T1), a página `{ entradas, cursor, cheia }` (revisão da T2, I1) e a presença de membro fora das versões entregues ao checklist (revisão da T3, N5). Os valores neutros (`versao: 'local'`, `cenasAusentes: null`) foram postos de propósito pelo VER-072 até esta tarefa.

## Solução

1. **`aoVivoSupabase.ts`**: `registrar(l)` chama `rpc('registrar_acao', { p_episodio, p_comando, p_acao, p_cena, p_som, p_aviso, p_membro, p_dispositivo })` (exatamente as 8 chaves da função; o autor lido pela origem; sem `teste`); `criarLeitorDoRegistro(cliente)` chama `rpc('registro_do_episodio', { p_episodio, p_antes_em, p_antes_id, p_limite: TAMANHO_DA_PAGINA })` com o cursor **em texto, como o PostgREST o devolveu**, e devolve `{ entradas, cursor, cheia }`: o cursor da última linha **crua** com `id` e `criado_em` legíveis (antes do leitor estrito), `cheia` pelas linhas cruas, e as entradas pelo leitor estrito (a fora da forma é descartada, as outras ficam). Resposta que não é lista → `outro`; erros pelo motivo fixo, nunca o texto do servidor.
2. **`registro.ts`**: `cursorDaLinha(linha)`, o cursor de uma linha crua (só `id` uuid e `criado_em` instante ISO; objeto simples; propriedade própria de dados, getter não é chamado; nunca lança).
3. **`portas.ts`**: `LeitorDoRegistro.pagina` devolve `PaginaDoRegistro` `{ entradas, cursor, cheia }` (mudança da porta da Tarefa 2); `CanalDoEstudio.aoVersoes(f)` e `CanalDoEstado.aoVersaoDoEstado(f)`.
4. **`canalSupabase.ts`**: `lerPresentesDoEstudio(estado)` lê cada registro de presença uma vez: **primeiro** a versão pelo leitor tolerante (`lerVersaoDaMensagem`, só de aparelho: a presença de membro nunca entra, nem com uma versão válida), **depois** a presença pelo leitor estrito; `aoMudarPresenca` e `aoVersoes` usam a mesma função. `aoVersaoDoEstado` lê a versão do evento `estado` com remetente pelo leitor tolerante. As alças entregam só `{ usuario, versao }` e a versão.
5. **`comandos.ts` e `palco.ts`**: a `LinhaDoRegistro` perde o `teste` (e `linhaDoRegistro` perde o `modo` do contexto); o palco ganha a dependência opcional `versao` (padrão `local`) e a publica no estado no ar.
6. **`executor.ts`**: dependência nova `cenasCadastradas(): readonly string[] | null`; `atualizarSituacao()` conta, com nível READ_USER ou mais, os `nome_obs` distintos que `obs.cenas()` não tem pelo nome exato; qualquer lista desconhecida, nível abaixo ou sem OBS → `null`. A `situacao()` só devolve a última contagem (sem OBS, `null`).
7. **Versão do build**: `vite.config.ts` exporta `versaoDoBuild(env)` (os 7 primeiros de `VERCEL_GIT_COMMIT_SHA` com 40 hexadecimais minúsculos; senão `local`) e define `__VERSAO_DO_APP__` com `JSON.stringify(versaoDoBuild((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}))`; `src/app/versao.ts` (novo) lê a constante (`declare const`) e a relê por `lerVersao` (`local` sem o `define`).
8. **Composição**: `acompanharEstudio` marca toda presença por `comVersaoDoApp(p)` (a versão do build em toda presença de aparelho, nas três rotas); `PalcoNoAr.tsx` dá ao palco `versao: VERSAO_DO_APP` e ao executor `cenasCadastradas` (os `nome_obs` da sessão no ar); `ServicosDeAoVivo` ganha `registro` (`criarLeitorDoRegistro`); os falsos ganham `criarRegistroFalso` e `aoVivoVazio().registro`.

## Por que esta solução

- **Uma só `rpc` com as chaves exatas** da migração: o servidor decide origem, modo e hora (D2), e o teste prende as 8 chaves e a ausência de `teste` e de `insert`; o autor é lido **pela origem** (um objeto com as duas chaves por erro de programação nunca manda as duas).
- **Cursor e `cheia` pelas linhas cruas**: o leitor estrito continua sendo a única porta para a tela (nada fora da forma vira entrada), mas uma linha descartada não apaga a informação de paginação. Se a última linha crua nem tem `id`/`criado_em` legíveis, o cursor volta para a última que tem os dois: a próxima página repete linhas (que `juntarEntradas` descarta por `id`), nunca pula.
- **Cursor em texto**: o `Date` perderia os microssegundos e a página repetiria ou pularia linhas no mesmo milissegundo (revisão da T1).
- **Versão antes do estrito, na mesma passada**: a sabotagem "tolerante só nas válidas" cai no teste; e o objeto entregue é novo, com dois campos, então nada da mensagem recusada vaza (tipo, situação, comando).
- **Presença de membro fora** (revisão da T3, N5): o painel e as apresentadoras não são "aparelhos"; sem o filtro, uma presença de membro com versão (deploy futuro) entraria na conta do item "Todos os aparelhos na versão do painel".
- **Cenas contadas na releitura da situação** (cadência que o palco já tem, 15 s e eventos do OBS): nenhum `getScenes` a cada `situacao()` (que é síncrona e é chamada a cada publicação), e o mesmo nível exigido pelo OBS (READ_USER).
- **Versão trocada em `acompanharEstudio`**: as três rotas de dispositivo levam a versão real sem cada uma lembrar dela (as telas de `/camera` e `/obs/camera` são da Tarefa 6); o palco também a dá explicitamente.
- **`globalThis` no `vite.config.ts`**: passa no `tsc` sem `@types/node` e sem dependência nova (D10), como o `licencasNoDeploy` já faz com o `node:fs`.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Página com linha descartada vira `ErroDoAoVivo('outro')` (alternativa da revisão da T2) | a tela mostraria "Não foi possível ler o registro." para um episódio inteiro por causa de uma linha antiga fora da forma; a decisão do controlador foi `{ entradas, cursor, cheia }` |
| Cursor por `cursorDepois(entradas)` (as filtradas) | recua com a última linha descartada e some com a página toda descartada (fim falso) |
| `cheia` = `entradas.length === TAMANHO_DA_PAGINA` | uma linha descartada esconde as mais antigas |
| Validar a linha inteira para tirar o cursor | o cursor só precisa de `id` e `criado_em`; exigir o resto perde a paginação justamente na linha que o leitor recusa |
| Ler `obs.cenas()` em `situacao()` | `situacao()` é síncrona e chamada a cada publicação; seria uma leitura do OBS por mensagem |
| Contar as cenas no palco (domínio `aovivo`) | `aovivo` não conhece o OBS (D1 do PLA-004); quem fala com o OBS é o executor |
| `process.env` direto no `vite.config.ts` | o `tsc` sem os tipos do Node dá `TS2591` (provado pela sabotagem s08); `@types/node` seria dependência nova (D10) |
| Forma de função do `defineConfig` (`({ mode }) => …`) | o `implantacao.test.ts` lê o `export default` como objeto (worker, plugins e agora `define`) |
| Versão em `CameraNoAr`/`ObsCameraNoAr` uma a uma | essas telas são da Tarefa 6; uma rota que esquecesse mandaria `local` para sempre |
| Filtrar a presença de membro só no checklist (Tarefa 6) | a alça já entregaria uma "versão de aparelho" que não é de aparelho; o filtro mora onde a mensagem crua é lida |
| Manter `modo` no contexto de `linhaDoRegistro` | parâmetro sem uso depois que o `teste` saiu; o `tsc` (excesso de propriedade) garante que nenhum chamador ficou para trás |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`src/shared/infra/aoVivoSupabase.ts`](../../src/shared/infra/aoVivoSupabase.ts#L265-L280) | 6–7, 168–169, 265–280, 283–316 | `registrar` pela [`rpc('registrar_acao')`](../../src/shared/infra/aoVivoSupabase.ts#L265-L280); [`criarLeitorDoRegistro`](../../src/shared/infra/aoVivoSupabase.ts#L283-L316) |
| [`src/shared/infra/canalSupabase.ts`](../../src/shared/infra/canalSupabase.ts#L364-L377) | 2, 364–377, 436–442, 485–519 | `aoMudarPresenca` e [`aoVersoes`](../../src/shared/infra/canalSupabase.ts#L364-L377) por `lerPresentesDoEstudio`; [`aoVersaoDoEstado`](../../src/shared/infra/canalSupabase.ts#L436-L442); [`lerPresentesDoEstudio` e `ehPresencaDeMembro`](../../src/shared/infra/canalSupabase.ts#L485-L519) |
| [`src/domains/aovivo/portas.ts`](../../src/domains/aovivo/portas.ts#L176-L204) | 11, 47–52, 90–91, 170, 176–204 | [`aoVersoes`](../../src/domains/aovivo/portas.ts#L47-L52), [`aoVersaoDoEstado`](../../src/domains/aovivo/portas.ts#L90-L91), [`LeitorDoRegistro` e `PaginaDoRegistro`](../../src/domains/aovivo/portas.ts#L176-L204) |
| [`src/domains/aovivo/registro.ts`](../../src/domains/aovivo/registro.ts#L187-L205) | 187–205 | `cursorDaLinha` (no fim, nenhuma âncora do VER-071 se desloca) |
| [`src/domains/aovivo/comandos.ts`](../../src/domains/aovivo/comandos.ts#L104-L116) | 104–116, 132–154 | `LinhaDoRegistro` sem `teste`; `linhaDoRegistro` sem `modo` |
| [`src/domains/aovivo/palco.ts`](../../src/domains/aovivo/palco.ts#L59-L60) | 3, 59–60, 181, 317 | dependência `versao`; o estado nasce com ela; `linhaDoRegistro` sem `modo` |
| [`src/domains/obs/executor.ts`](../../src/domains/obs/executor.ts#L47-L51) | 47–51, 73–80, 157, 190–192, 201–210 | `cenasCadastradas`; `lido.cenasAusentes`; a contagem em `atualizarSituacao`; [`contarAusentes`](../../src/domains/obs/executor.ts#L201-L210) |
| [`vite.config.ts`](../../vite.config.ts#L30-L46) | 30–46 | `versaoDoBuild` e `define` (`__VERSAO_DO_APP__`) |
| [`src/app/versao.ts`](../../src/app/versao.ts#L1-L16) | 1–16 | novo: `VERSAO_DO_APP` e `versaoDaPagina` (a relida por `lerVersao`, testável sem o `define`; revisão N2) |
| [`src/app/useDispositivo.ts`](../../src/app/useDispositivo.ts#L279-L287) | 12, 121, 179, 279–287 | `comVersaoDoApp` em toda marcação |
| [`src/app/telas/PalcoNoAr.tsx`](../../src/app/telas/PalcoNoAr.tsx#L298-L299) | 14, 298–299, 394, 602 | `cenasCadastradas` ao executor; `versao` ao palco e na presença |
| [`src/app/servicos.ts`](../../src/app/servicos.ts#L107-L108) | 5, 19, 107–108, 174 | `ServicosDeAoVivo.registro` |
| [`src/app/servicosFalsos.ts`](../../src/app/servicosFalsos.ts#L1060-L1085) | 23, 904, 1060–1085 | `criarRegistroFalso`; `aoVivoVazio().registro` |
| [`src/shared/infra/aoVivoSupabase.test.ts`](../../src/shared/infra/aoVivoSupabase.test.ts#L412-L554) | 4, 66, 327–347, 412–554 | `registrar-por-rpc` (3 desde a revisão: o caso de toque confere o objeto exato, sem `p_dispositivo`; no lugar de `palco-registra` e `palco-registra-gesto`, mesmas linhas), `registrar-erros` (5), `pagina-do-registro`, `pagina-com-linha-descartada` |
| [`src/shared/infra/canalSupabase.test.ts`](../../src/shared/infra/canalSupabase.test.ts#L1134-L1300) | 1134–1300 | bloco `versão das mensagens recusadas` (5) |
| [`src/domains/obs/executor.test.ts`](../../src/domains/obs/executor.test.ts#L382-L451) | 80, 97, 317, 327, 382–451 | bloco `cenas cadastradas no OBS` (7) |
| [`src/domains/aovivo/registro.test.ts`](../../src/domains/aovivo/registro.test.ts#L237-L264) | 2, 237–264 | `cursor-da-linha-crua` (14) |
| [`src/domains/aovivo/comandos.test.ts`](../../src/domains/aovivo/comandos.test.ts#L117-L119), [`palco.test.ts`](../../src/domains/aovivo/palco.test.ts#L1542-L1551) | comandos 117–134, 192–207; palco 88, 285, 308, 483–500, 840, 1346, 1408, 1542–1551 | linhas esperadas sem `teste`; `registro-sem-teste`; `versao-no-estado` |
| [`src/app/implantacao.test.ts`](../../src/app/implantacao.test.ts#L135-L173), [`servicosFalsos.test.ts`](../../src/app/servicosFalsos.test.ts#L312-L369), [`useDispositivo.test.ts`](../../src/app/useDispositivo.test.ts#L1-L41), [`servicos.test.ts`](../../src/app/servicos.test.ts#L143-L144) | — | `versao-do-build` (2) e `versao-do-app`; `registro-falso` e `canal-falso-entrega-a-versao-recusada`; os 2 de `comVersaoDoApp`; `registro` nos serviços |
| [`src/app/telas/PalcoNoAr.test.tsx`](../../src/app/telas/PalcoNoAr.test.tsx#L1246-L1268) | 353, 364, 1246–1268 | versão simulada (`vi.mock('../versao')` no fim); `palco-leva-versao-e-cenas-ausentes`, `palco-sem-episodio-cenas-desconhecidas` |
| `CameraNoAr.tsx` (369), `ObsCameraNoAr.tsx` (341) | mesmas linhas | o literal `versao: 'local'` ganhou, na mesma linha, o comentário de que `comVersaoDoApp` o troca pela versão do build (revisão N4) |
| `CameraNoAr.test.tsx` (439, 609), `ObsCameraNoAr.test.tsx` (579), `TelaDeDispositivo.test.tsx` (72), e `vi.mock('../versao')` no fim dos três | mesmas linhas + fim | a presença esperada com a versão simulada `abc1234` (revisão I1: testes que não dependem de `VERCEL_GIT_COMMIT_SHA`) |
| `Controle.test.tsx` (75), `Painel.test.tsx` (80, 139, 194, 233, 259, 313), `AbaAoVivo.test.tsx` (555, 1110, 1141, 1169) | mesmas linhas | `registro: aoVivoVazio().registro` nos `ServicosDeAoVivo` montados à mão (exigido pelo `typecheck`) |
| READMEs: [`src/shared/infra/`](../../src/shared/infra/README.md), [`src/domains/aovivo/`](../../src/domains/aovivo/README.md), [`src/domains/obs/`](../../src/domains/obs/README.md), [`src/domains/`](../../src/domains/README.md), [`src/app/`](../../src/app/README.md), [`src/app/telas/`](../../src/app/telas/README.md), [`docs/verificacoes/`](README.md) | — | o que passou a ser falso (insert direto, `teste` até a Tarefa 4, valores neutros), "Onde", contagens, "Arquivos" (`src/app/`: `useDispositivo.test.ts`, `versao.ts`) e Riscos |

**Âncoras de registros antigos** (nenhum arquivo citado encolheu; `check-docs` 0). Deslocamentos, conferidos com `git show HEAD:<arquivo>` × o arquivo novo (`difflib`), anotados aqui em vez de espremer código para não mover linhas:

- `aoVivoSupabase.ts` (280 → 316): +1 a partir da linha 7 (import de `registro.ts`): VER-038 `#L1-L236` → 1–237 e `#L13-L236` → 14–237; VER-061 `#L12` → 13; VER-064 `#L100-L121` → 101–122; VER-046 `#L118-L121` → 119–122; VER-059 `#L205-L243` → 206–244.
- `canalSupabase.ts` (476 → 519): +1 a partir da linha 2 (import de `checklist.ts`) até a 362; VER-038 `#L1-L343` → 1–344 e `#L73-L343` → 74–344; VER-051 `#L1-L7` → 1–8, `#L75-L83` → 76–84, `#L284-L323` → 285–324, `#L415-L423` → 416–424; VER-061 `#L4-L15` → 5–16; VER-047 `#L309-L363` → 310–364; VER-046 `#L329-L336` → 330–337.
- `portas.ts` (182 → 204): +1 a partir da 11, +7 a partir da 49, +9 a partir da 87: VER-058 `#L1-L26` → 1–27; VER-035 `#L1-L95` → 1–104; VER-061 `#L11-L15` → 12–16; VER-047 `#L44-L84` → 45–93; VER-046 `#L49-L55` → 56–62; VER-059 `#L84-L141` → 93–150; VER-071 `#L160-L175` → 169–197 (a porta mudou nesta tarefa).
- `comandos.ts` (185 → 183): −1 a partir da 113 e −2 a partir da 133 (as linhas do `teste`): VER-035 `#L1-L140` → 1–139; VER-059 `#L97-L179` → 97–177; VER-071 `#L104-L117` → 104–116 e `#L135-L156` → 134–154. O arquivo continua com mais linhas que a maior âncora (179).
- `palco.ts` (463 → 466): +1 a partir da 3, +3 a partir da 58: VER-039 `#L1-L190` → 1–193; VER-059 `#L1-L456` → 1–459; VER-046 `#L11-L47` → 12–48, `#L182-L226` → 185–229, `#L245-L284` → 248–287; VER-047 `#L27-L33` → 28–34; VER-040 `#L44-L49` → 45–50; VER-044 `#L59` → 62; VER-072 `#L178` (o `versao: 'local'`) → 181, trocada; VER-071 `#L311-L319` → 314–322.
- `executor.ts` (192 → 210): +5 a partir da 47, +6 a partir da 79: VER-039 `#L1-L171` → 1–177; VER-072 `#L151` (o `cenasAusentes: null`) → 157, trocada; VER-046 `#L175-L186` → 181–194.
- `vite.config.ts` (42 → 57): +15 a partir da 30 (`versaoDoBuild` e `define` antes e dentro do `export default`): VER-062 `#L5-L35` → 5–50.
- `useDispositivo.ts` (277 → 287): +1 a partir da 12 (import de `versao.ts`): VER-046 `#L7-L18` → 7–19; VER-040 `#L36-L98` → 37–99 e `#L100-L217` → 101–218; VER-065 `#L103-L113` → 104–114 e `#L141-L149` → 142–150; VER-052 `#L107-L258` → 108–259; VER-056 `#L120-L121` → 121–122 (o comentário da 121 ganhou a frase da versão).
- `PalcoNoAr.tsx` (725 → 729): +1 a partir da 14, +3 a partir da 298, +4 a partir da 393; as faixas dos VER-040, VER-046, VER-047, VER-052, VER-053, VER-056, VER-059 e VER-064 andam 1 a 4 linhas (ex.: VER-040 `#L216-L326` → 217–329, VER-064 `#L372-L425` → 375–429, VER-052 `#L594-L597` → 598–601); VER-072 `#L598` (a presença com `versao: 'local'`) → 602, trocada.
- `servicos.ts` (219 → 221): +2 a partir da 107: VER-038 `#L83-L149` → 83–151; VER-051 `#L97-L115` → 97–117 e `#L152-L181` → 154–183; VER-052 `#L103-L108` → 103–110; VER-061 `#L110-L126` → 112–128.
- Sem deslocamento (mudança só no fim ou na mesma linha): `registro.ts`, os testes (`aoVivoSupabase.test.ts` usa no fim um `import` e as constantes novas, que o módulo sobe; `servicosFalsos.test.ts` e `PalcoNoAr.test.tsx`, idem, com o `vi.mock` no fim), `servicosFalsos.ts` e os READMEs (as linhas citadas pelos VER-067, VER-068, VER-071 e VER-072 só mudaram de texto: `src/domains/README.md#L78`, `src/domains/obs/README.md#L104` e `src/app/telas/README.md#L151` dizem agora o estado desta tarefa).

## Lógica

```mermaid
flowchart LR
    subgraph Escrita
      P["palco: linhaDoRegistro (sem teste)"] --> R["rpc('registrar_acao', 8 chaves)"] --> B[("registrar_acao: origem, modo e hora no servidor")]
    end
    subgraph Leitura
      T["tela (Tarefa 5)"] -- "pagina(ep, cursor texto)" --> L["rpc('registro_do_episodio', p_limite 50)"]
      L --> C["linhas cruas"]
      C -- "última com id e criado_em" --> K["cursor"]
      C -- "quantas" --> H["cheia"]
      C -- "lerEntradaDoRegistro" --> E["entradas"]
    end
    subgraph Versão
      M["presença ou estado (corpo cru)"] -- "1º lerVersaoDaMensagem (aparelho)" --> V["aoVersoes / aoVersaoDoEstado: só a versão"]
      M -- "2º leitor estrito" --> S["aoMudarPresenca / aoEstado"]
    end
```

| Caso | Antes | Depois |
|---|---|---|
| ação executada no palco | `from('registro_acoes').insert({ …, teste })` (recusado desde a nona migração) | `rpc('registrar_acao', { p_episodio, p_comando, p_acao, p_cena, p_som, p_aviso, p_membro, p_dispositivo })` |
| página de 50 com a 50ª fora da forma | (porta sem adaptador; com `cursorDepois` das filtradas: cursor da 49ª, 49 linhas → "acabou") | 49 entradas, cursor da 50ª, `cheia: true` |
| presença de uma página de um deploy futuro (chave nova) | descartada; a tela vê "desconectado" | descartada no estrito; `aoVersoes` recebe `{ usuario, versao }` |
| presença de membro (com ou sem versão) | — | nunca chega a `aoVersoes` |
| cenas `A`, `B` cadastradas; OBS com `A` | `cenasAusentes: null` | `1` (com READ_USER); `null` abaixo dele, sem OBS ou sem carga |
| versão no estado e na presença | `local` | `versaoDoBuild(env)`: os 7 primeiros do `VERCEL_GIT_COMMIT_SHA`, ou `local` |

## Exemplo

- **Página com linha descartada** (`pagina-com-linha-descartada`): 50 linhas cruas, da `…000050` (19:59:00.100000) à `…000001` (19:10:00.100049); a 50ª com `origem: 'gesto'` e membro (fora da forma) → `entradas.length = 49`, `cursor = { antesEm: '2026-11-28T19:10:00.100049+00:00', antesId: 'aa000000-0000-4000-8000-000000000001' }`, `cheia = true`. A página seguinte pede `p_antes_em` exatamente com esse texto (microssegundos inclusive). Com a última crua de `criado_em` ilegível (`28/11/2026`) numa página de 3, o cursor volta para a 2ª (nunca pula a 3ª).
- **Cenas** (`cenas-ausentes`): cadastradas `A`, `B`; OBS `['A']` → 1; OBS `['A', 'B', 'C']` → 0; OBS `[]` → 2; OBS `['a', 'B ']` com cadastradas `A`, `B`, `A` → 2 (nome exato; `A` repetida conta uma vez); cadastradas `[]` → 0. Na rota (`palco-leva-versao-e-cenas-ausentes`), a carga com "Abertura" e "Fechamento" contra o OBS falso com só "Abertura" publica `obs.cenasAusentes = 1` no estado e na presença.
- **Versão**: `versaoDoBuild({ VERCEL_GIT_COMMIT_SHA: '0123456789abcdef0123456789abcdef01234567' })` = `'0123456'`; `{}` → `'local'`; o sha em maiúsculas, com 41 caracteres ou com espaço → `'local'`. Na rota do palco com `../versao` simulada como `abc1234`, a presença e o estado levam `versao: 'abc1234'`.
- **Erro**: `registrar_acao` respondendo `{ code: '22023', message: 'detalhe interno do servidor: …' }` → `ErroDoAoVivo` com `motivo = 'invalido'` e mensagem `Erro do ao vivo: invalido` (o texto do servidor não aparece em nenhuma propriedade do erro).

## Verificação

**TDD.** Testes escritos antes (Passo 1): `npx vitest run src/shared/infra src/domains/obs src/domains/aovivo src/app/implantacao.test.ts src/app/servicosFalsos.test.ts src/app/useDispositivo.test.ts` → **42 falhas** (as `rpc`, as alças, o executor, a versão do build, os falsos, as linhas sem `teste`), mais os casos de `null` do executor que já passavam (o valor neutro). Depois da implementação, todos passam. Os testes de `cursorDaLinha` (`registro.test.ts`) e os dois da rota do palco (`PalcoNoAr.test.tsx`) vieram depois da implementação, como teste a mais; cada um foi provado por sabotagem (s24, s25, s26).

**Contagens** (antes da correção da revisão; os valores finais estão na seção da revisão). `npm test`: 80 → 81 arquivos e 3375 → 3418 testes (+43: `aoVivoSupabase.test.ts` 11 → 18, `canalSupabase.test.ts` 35 → 40, `executor.test.ts` 21 → 28, `registro.test.ts` 51 → 65, `palco.test.ts` 59 → 60, `implantacao.test.ts` 4 → 7, `servicosFalsos.test.ts` 8 → 10, `useDispositivo.test.ts` novo com 2, `PalcoNoAr.test.tsx` 70 → 72). `npm run typecheck` sem os tipos do Node.

**Sabotagens** (28, numa cópia do repositório em `sdd-e6/t4/copia`, `node_modules` por link; `npx vitest run --no-cache --no-fsModuleCache <arquivos de teste>`; a s08 pelo `npx tsc --noEmit`; cada troca desfeita; `diff -rq` cópia × repositório igual e `sha256sum` de `src/`, `supabase/` e `vite.config.ts` do repositório igual antes e depois de cada rodada). Rodada A e rodada R2 (sobre o código final): **28/28** nas duas.

| # | Sabotagem | Teste que cai |
|---|---|---|
| s01 | `registrar` volta ao `insert` direto | `registrar-por-rpc` (2) e mais 5 |
| s02 | a mensagem do servidor entra no erro | `registrar-erros` (4), `erros-do-ao-vivo` |
| s03 | linha aceita sem `lerEntradaDoRegistro` | `pagina-do-registro`, `pagina-com-linha-descartada` |
| s04 | cenas ausentes contadas ao contrário | `cenas-ausentes` |
| s05 | versão com o sha inteiro | `versao-do-build` |
| s06 | leitor tolerante depois do estrito (só nas válidas) | `presenca-recusada-ainda-da-versao` (+2) |
| s07 | a presença recusada inteira em `aoVersoes` | `versao-so-o-campo` (+2) |
| s08 | `process.env` direto no `vite.config.ts` | `typecheck`: `TS2591: Cannot find name 'process'` |
| s09 | cursor das entradas filtradas | `pagina-com-linha-descartada` |
| s10 | `cheia` pelas entradas | `pagina-com-linha-descartada` |
| s11 | resposta que não é lista vira página vazia | `pagina-do-registro` |
| s12 | cursor convertido por `Date` | `pagina-do-registro` |
| s13 | membro com versão contado como aparelho | `versao-so-o-campo` |
| s14 | versão do estado lida de qualquer evento | `estado-recusado-ainda-da-versao` |
| s15 | cenas lidas sem conferir o nível | `cenas-ausentes` (READ_OBS e desconhecido) (3) |
| s16 | `situacao()` sem conferir o navegador | `cenas-ausentes: o OBS some…` |
| s17 | cena cadastrada repetida conta duas vezes | `cenas-ausentes` |
| s18 | `teste: false` de volta na linha | 9 em `comandos.test.ts` e `palco.test.ts` |
| s19 | `p_teste` na `rpc` | `registrar-por-rpc` (2) |
| s20 | `p_membro` lido sem a origem | `registrar-por-rpc` (gesto) |
| s21 | presença sem `comVersaoDoApp` | `presenca-com-a-versao-do-build` |
| s22 | palco ignora a dependência `versao` | `versao-no-estado`, `palco-leva-versao-e-cenas-ausentes` |
| s23 | `versaoDoBuild` sem conferir a forma | `versao-do-build` |
| s24 | `cursorDaLinha` lê pelo acesso direto (chama getter) | `cursor-da-linha-crua: getter` |
| s25 | rota sem `cenasCadastradas` | `palco-leva-versao-e-cenas-ausentes` |
| s26 | rota sem `versao` para o palco | `palco-leva-versao-e-cenas-ausentes` |
| s27 | cursor só da última crua (sem voltar à legível) | `pagina-com-linha-descartada` |
| s28 | `comVersaoDoApp` também na presença de membro | `com-versao-do-app` |

**Dupla verificação** (decisão (a) do PLA-007):

- **R1 — releitura contra o brief, o plano e os encaminhamentos** (cada teste e cada item do controlador conferidos um a um): achou um *should-fix* e dois *nits* nos testes novos: `canal-falso-entrega-a-versao-recusada` esperava com `tique()` repetido (VER-068: espera por condição) → `vi.waitFor` com condição; o título de `registrar-erros` mostrava o status no lugar do motivo; `registrar-erros: rede e lançado` só testava a rede → renomeado. Mudança de teste: contagem reiniciada.
- **R2 — sabotagens de novo sobre o código final e varreduras** (`grep` por `teste` na linha e no `registrar`, `process.env`, `versao: 'local'` na produção, `registro_acoes` no código, `console` no código novo): 28/28; os dois `versao: 'local'` que restam (`CameraNoAr.tsx`, `ObsCameraNoAr.tsx`) são sobrescritos por `comVersaoDoApp` (teste `presenca-com-a-versao-do-build`) e saem na Tarefa 6. Limpa; um *nit* de texto (o comentário de `RepositorioDoPalco.registrar` passou a dizer "pela `rpc`"), com reconferência pontual pelo `typecheck` do `npm run check` final.
- **R3 — revisão das linhas de teste removidas e da assinatura da migração**: todas as asserções removidas são do `teste` na linha (a regra passou para o servidor, coberta pelo `e6-servidor-poe-hora-e-modo` do VER-070); as 8 chaves de `registrar_acao` e as 4 de `registro_do_episodio` iguais aos parâmetros da migração `20261128190000_registro_de_acoes.sql` (linhas 55–56 e 140). Limpa.
- Duas seguidas sem erro: **R2 e R3**.

**Revisão independente da Tarefa 4 (rodada 1) e correção** (`sdd-e6/rev-t4/relatorio.txt`): spec ✅; qualidade reprovada por 2 achados Importantes, os dois de teste, e 6 nits. Correção com gravidade aceitável (testes a mais, um literal comentado e documentação; decisão (a) do PLA-007), com reconferência pontual:

| Achado | Correção | Prova |
|---|---|---|
| I1 — testes dependiam do ambiente: com `VERCEL_GIT_COMMIT_SHA` definida, 5 testes de `CameraNoAr.test.tsx`, `ObsCameraNoAr.test.tsx` e `TelaDeDispositivo.test.tsx` caíam (o `define` é lido do ambiente também no Vitest, e a presença agora leva `VERSAO_DO_APP`) | `vi.mock('../versao', () => ({ VERSAO_DO_APP: 'abc1234' }))` no fim dos três arquivos (como em `PalcoNoAr.test.tsx` e `useDispositivo.test.ts`), com as presenças esperadas em `abc1234`. Escolhido no lugar de uma solução central (um `setupFiles` que simulasse `./versao` para todos): a central mexeria no `vite.config.ts`, simularia também o `versao-do-app` de `implantacao.test.ts` (que precisa do módulo real) e esconderia a simulação longe do teste; por arquivo é explícito e um valor diferente de `local` prova que as rotas de vídeo levam a versão da página | `VERCEL_GIT_COMMIT_SHA=abcdef1234 npx vitest run src/app`: 24 arquivos, 594 testes, 0 falhas; o mesmo com um sha de 40 hexadecimais: 0 falhas. Sabotagem s21b (sem `comVersaoDoApp`) derruba 5 testes desses três arquivos |
| I2 — `palco-leva-versao-e-cenas-ausentes` não distinguia `nome_obs` de nome de exibição | a cena nova da carga é `{ nomeExibicao: 'Abertura', nomeObs: 'Fechamento' }`: pelo `nome_obs`, 1 ausente; pelo nome de exibição, 0 | sabotagem s29 (`c.nomeObs` → `c.nomeExibicao` em `PalcoNoAr.tsx`) cai |
| N1 — o "autor pela origem" só era provado no gesto | `registrar-por-rpc: toque com as duas chaves de autor manda só o membro` (objeto exato, `p_dispositivo: null`) | sabotagem s30 (`p_dispositivo` por `'dispositivoId' in l`) cai |
| N2 — a revalidação por `lerVersao` em `versao.ts` não tinha teste (o Vitest troca `__VERSAO_DO_APP__` no código, sondado: mudar `globalThis` não muda o módulo) | `versaoDaPagina(embutida)` extraída e exportada; `VERSAO_DO_APP = versaoDaPagina(...)`; teste `versao-da-pagina` (maiúsculas, 8 caracteres, `<script>`, vazio, número, nulo, objeto → `local`) | sabotagem s31 (sem `lerVersao`) cai |
| N3 — encaminhamento à T5 que faltava | nos Riscos | — |
| N4 — literal `versao: 'local'` enganoso em `CameraNoAr.tsx`/`ObsCameraNoAr.tsx` | comentário na mesma linha (`trocada pela versão do build em acompanharEstudio`). Escolhido no lugar de `VERSAO_DO_APP`: usar a constante exigiria uma linha de `import` e deslocaria as âncoras dos VER-051 a VER-065 nos dois arquivos; o tamanho dos arquivos não muda | — |
| N5 — âncora do `vite.config.ts` | `#L30-L46` (a 47 é o comentário do `worker`) | `check-docs` 0 |
| N6 — nome do registro | mantido `2026-11-28-073-e6-adaptadores-do-registro.md`; o PLA-007 e o brief da tarefa diziam `…-073-e6-adaptadores-registro.md` (divergência só de texto; todos os links apontam para o nome real) | `check-docs` 0 |

Reconferência pontual: os seis arquivos de teste tocados (`CameraNoAr`, `ObsCameraNoAr`, `TelaDeDispositivo`, `PalcoNoAr`, `implantacao`, `aoVivoSupabase`): 233 testes, 0 falhas; `src/app` com a variável definida (acima); sabotagens s21b, s29, s30 e s31 (4/4) numa cópia renovada (`diff -rq` e `sha256sum` iguais); `check-docs` e `check-doc-secrets` 0; depois o `npm run check` completo. Total de sabotagens desta tarefa: 32 (28 + 4), todas pegas. `npm test` passa a 3420 testes (`aoVivoSupabase.test.ts` 19, `implantacao.test.ts` 8).

**`npm run check`** com este registro no working tree: **0 erros** (`typecheck` sem os tipos do Node; `npm test` 81 arquivos e 3418 testes antes da correção da revisão, 3420 depois; `check-docs` 0 em 110 `.md` e 73 registros; `check-doc-secrets` 0; `rpc:grants-check` 0 e `data-api:check` 0 em 9 migrações; `check-deps-audit` 0). Rodado de novo como último ato depois desta frase.

**Revisão focada da correção:** aprovada; 0 críticos, 0 importantes. Confirmou que `versaoDaPagina` tem o mesmo comportamento do código anterior e que os comentários de `versao: 'local'` não deslocam âncoras; `src/app` com `VERCEL_GIT_COMMIT_SHA` definida (curto inválido e 40 hex) sem falha; s29 e s31 caem. Nits: três âncoras de teste e a nota nas contagens, corrigidos; o teste `versao-da-pagina` está no describe de `implantacao.test.ts` citado. Reconferência pontual: `check-docs` e `check-doc-secrets`.

## Riscos

- **Sem projeto real:** as duas `rpc` foram testadas com um cliente falso aqui e em PGlite no VER-070; a resposta real do PostgREST (o texto de `criado_em`) e o erro real ficam para a conferência da Tarefa 8.
- **Alças sem tela:** `aoVersoes`, `aoVersaoDoEstado`, `cheia` e o cursor da porta só existem no adaptador e nos falsos; a tela do registro é da Tarefa 5 (que deve esconder "Mostrar mais antigas" só com `cheia === false` e pedir pelo cursor da porta) e o aviso de versão, da Tarefa 6 (que conta os aparelhos por `aoVersoes`; o `null` de versão só vale para dispositivo, e a presença de membro já não chega).
- **Encaminhamento à Tarefa 5 (revisão da T4, N3):** com `cheia === true` e `cursor === null` (página cheia em que nenhuma linha crua tem `id` e `criado_em` legíveis), a tela **não** pede a página seguinte: com cursor nulo ela repetiria a primeira página em laço; trata como fim (ou erro) do histórico.
- **Testes e o ambiente (revisão da T4, I1):** o `define` é calculado do ambiente também no Vitest; todo teste que espera a versão na presença ou no estado simula `../versao` (ou compara com `versaoDoBuild(env)`). Um teste novo que espere `local` sem simular volta a depender de `VERCEL_GIT_COMMIT_SHA`.
- **Deploy da E6 ainda mistura versões em silêncio** (D7, limite): as páginas da E5 abertas não mandam `versao` (o leitor estrito novo as recusa e o tolerante não acha versão); o aviso vale do deploy seguinte em diante.
- **F3:** sem a opção "Enable access to System Environment Variables" na Vercel, todas as páginas dizem `local`.
- **Cenas:** a contagem anda na cadência da releitura da situação do palco (15 s e eventos do OBS): uma cena renomeada no OBS ou uma releitura das listas aparece na leitura seguinte, não na hora. Comparação pelo nome exato, como a troca de cena.
- **Versão sobrescrita:** `CameraNoAr.tsx` e `ObsCameraNoAr.tsx` ainda escrevem `versao: 'local'` no corpo da presença; `acompanharEstudio` o troca. Se uma rota futura marcar presença sem passar por `acompanharEstudio`, levaria a versão que escrever.
- **Âncoras deslocadas** (seção "Onde"): as faixas dos registros antigos em `aoVivoSupabase.ts`, `canalSupabase.ts`, `portas.ts`, `comandos.ts`, `palco.ts`, `executor.ts`, `vite.config.ts`, `useDispositivo.ts`, `PalcoNoAr.tsx` e `servicos.ts` andam de 1 a 22 linhas; nenhum arquivo encolheu abaixo de uma âncora.
- **Testes de tela tocados só para compilar:** `Controle.test.tsx`, `Painel.test.tsx` e `AbaAoVivo.test.tsx` ganharam o `registro` nos serviços montados à mão (mesmas linhas); nenhuma expectativa mudou.
