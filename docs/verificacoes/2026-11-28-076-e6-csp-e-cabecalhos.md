# VER-076 — E6, Tarefa 7: CSP e cabeçalhos de segurança no deploy, conferidos no Chromium

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-076 |
| Título | E6, Tarefa 7: `Content-Security-Policy`, `X-Content-Type-Options` e `Referrer-Policy` no `vercel.json` (D12 do PLA-007), 4 testes do `vercel.json` e do hash do script em linha, e conferência no Chromium 153 com o build servido pelos cabeçalhos do próprio `vercel.json` |
| Gravidade | média |
| Tipo | segurança · implantação |
| Data | 2026-11-28 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-076-e6-csp-e-cabecalhos.md` |
| Arquivos | `vercel.json`, `src/app/implantacao.test.ts`, `src/app/README.md`, `docs/verificacoes/README.md`, `docs/verificacoes/2026-11-28-076-e6-csp-e-cabecalhos.md` |

## Problema

O app ia ao ar sem CSP (pendência desde a E5: PLA-006, D9 e Riscos; PLA-007, "App sem CSP" → D12). Sem ela, um script injetado (dependência comprometida, HTML de terceiro, extensão de página) rodaria com a sessão do membro ou do dispositivo e poderia falar com qualquer origem; a página podia entrar num `<iframe>` alheio; e nada impedia uma mudança futura de abrir `eval` ou a telemetria do MediaPipe (`odml.pa.googleapis.com`, F6 do PLA-006) sem que um teste reprovasse.

## Era proposital?

Sim, era o corte do plano: a CSP ficou para a E6 porque dependia do WASM do MediaPipe no worker (E5) e do `index.html` estável. O [PLA-007](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md), Tarefa 7, fixa os valores (D12) e as premissas F4–F6; a regra de parar se o MediaPipe exigir `'unsafe-eval'` é do plano. Nenhum código anterior dependia da ausência de CSP.

## Solução

1. **`vercel.json`**: uma segunda regra de `headers`, `source: "/(.*)"`, com a CSP da D12, `X-Content-Type-Options: nosniff` e `Referrer-Policy: same-origin`. A regra `/assets/(.*)` continua só com o `Cache-Control` imutável.
2. **`implantacao.test.ts`**: 4 testes novos (escritos antes e vistos falhar): `csp-presente`, `csp-sem-unsafe`, `csp-com-o-hash-do-script` e `csp-cobre-as-origens`.
3. **`src/app/README.md`**: a tabela "por que cada fonte" (seção Lógica), a linha do `implantacao.test.ts` em "Onde", a contagem de testes e um risco.

CSP gravada (uma linha no `vercel.json`):

```
default-src 'self'; script-src 'self' 'sha256-hwrnTq8DYIP/9Al7kWy4dhVIwuxPS1yYt+uU2K7zsMo=' 'wasm-unsafe-eval'; worker-src 'self';
connect-src 'self' https://*.supabase.co wss://*.supabase.co ws://127.0.0.1:* blob:; img-src 'self' data: blob: https://*.supabase.co;
media-src 'self' blob: https://*.supabase.co; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com;
object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

## Por que esta solução

- **Valores da D12, um a um, conferidos na fonte.** O único worker nasce de `new Worker(new URL('./reconhecedor.worker.ts', import.meta.url), { type: 'module' })` ([`reconhecedorMediapipe.ts`](../../src/shared/infra/reconhecedorMediapipe.ts#L36-L36)), que o build transforma em `/assets/reconhecedor.worker-<hash>.js`: `worker-src 'self'` basta. O worker busca o WASM e o modelo de `/assets/`, confere o SHA-256 e passa o WASM ao MediaPipe como `blob:` ([`nucleoDoReconhecedor.ts`](../../src/shared/infra/nucleoDoReconhecedor.ts#L165-L167)): daí `connect-src blob:` e `'wasm-unsafe-eval'`. O app fala com o Supabase por `https` (REST, Auth, Storage, inclusive o envio por `XMLHttpRequest`) e `wss` (Realtime), e o palco com o obs-websocket em `ws://127.0.0.1:<porta>` ([`obsWebsocket.ts`](../../src/shared/infra/obsWebsocket.ts#L114-L114)). As fontes do Google entram pelo `index.html` (D12; hospedá-las é decisão do responsável).
- **O `realtime-js` também tem um `new Worker(<blob:>)`** no bundle (heartbeat em worker), mas só com a opção `worker: true`, que o app não liga ([`supabase.ts`](../../src/shared/infra/supabase.ts) não passa opções de Realtime): por isso não há `blob:` em `worker-src`. A conferência no navegador confirma (nenhuma violação de `worker-src`).
- **Hash em vez de `'unsafe-inline'`**: o script em linha do `index.html` precisa rodar antes do CSS (classe do palco e da câmera do OBS, N2 do PLA-005). O teste recalcula o SHA-256 do texto exato e compara com o `vercel.json`, então mudar o script sem atualizar a CSP reprova. O hash é o mesmo na fonte e no build (conferido nos dois, abaixo).
- **Estilos sem `'unsafe-inline'`**: o React escreve `style` pelo CSSOM e o script em linha usa `style.colorScheme` (CSSOM): nada disso é bloqueado por `style-src`. O build não cria `<style>` (varredura do bundle).
- **Arquitetura**: nada muda no domínio nem nos adaptadores; a política é configuração de implantação, testada onde a configuração de build e deploy já é testada (`implantacao.test.ts`, VER-062), com o mesmo conversor de `source` da Vercel (`fonteDaVercelParaRegExp`).

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| `'unsafe-inline'` em `script-src` (ou mover o script em linha para um arquivo) | `'unsafe-inline'` anula a proteção contra injeção; mover o script para um arquivo externo o atrasaria para depois do CSS (piscada do fundo na Fonte do OBS, N2 do PLA-005) e mexeria no `index.html` citado por âncoras antigas. |
| `'unsafe-eval'` em `script-src` | O MediaPipe 1.2.3 não precisa (F6, abaixo); `'wasm-unsafe-eval'` libera só o WebAssembly. |
| `worker-src 'self' blob:` (sugerido para conferência pelo controlador) | Nenhum worker nasce de `blob:` no app (o do `realtime-js` não é ligado); a conferência no Chromium passou com `'self'` só. Acrescentar `blob:` afrouxaria sem uso; fica para o dia em que um worker de `blob:` existir. |
| CSP em `<meta http-equiv>` no `index.html` | Não vale para o worker (que recebe a CSP pela resposta do próprio script), não aceita `frame-ancestors` e mudaria o `index.html`. |
| `Content-Security-Policy-Report-Only` primeiro | Sem coletor de relatórios no projeto (DES-001 §2, sem custo); a conferência no Chromium faz o papel do período de observação. |
| Origem exata do projeto (`https://<ref>.supabase.co`) no lugar de `*.supabase.co` | Exigiria uma variável nova no `vercel.json` (que não lê variáveis) ou um passo de build; a D12 aceita o curinga de subdomínio do Supabase (não é `*` solto). |
| Fechar `data:`/`blob:` de `img-src` e `blob:` de `media-src` agora | Estão na D12; hoje nenhuma tela os usa (o QR é `<svg>`, as prévias são URLs assinadas). Fechar é mudança de decisão, levada ao responsável (Riscos). |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`vercel.json`](../../vercel.json#L8-L18) | 8–18 | regra nova `/(.*)` com `Content-Security-Policy` (D12), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`; a rewrite e a regra de `/assets/` (1–7) intactas |
| [`src/app/implantacao.test.ts`](../../src/app/implantacao.test.ts#L175-L300) | 175–300 | `lerCsp` (diretiva repetida reprova), `scriptEmLinhaDoIndex`, `sha256Base64` (`crypto.subtle`, desde a revisão, N3), e os testes `csp-presente` (218), `csp-sem-unsafe` (253), `csp-com-o-hash-do-script` (274), `csp-cobre-as-origens` (286) |
| [`src/app/README.md`](../../src/app/README.md#L157-L171) | 85, 157–171, 179, 198 | "Onde": `implantacao.test.ts` com 12 testes; Lógica: tabela "por que cada fonte"; Verificação: 126 testes na pasta; Riscos: CSP conferida só no Chromium |
| [`docs/verificacoes/README.md`](README.md) | 14, 129 | campo "Arquivos" e linha deste registro |

## Lógica

```mermaid
flowchart LR
    R[pedido /obs/palco] --> H{headers do vercel.json<br/>casados pelo caminho pedido}
    H -->|"/(.*)"| C[CSP + nosniff + Referrer-Policy]
    R --> F{arquivo existe?}
    F -- não --> W[rewrite → /index.html]
    W --> P[página com a CSP]
    P -->|script em linha| S1{hash confere?} -->|sim| OK1[classe palco]
    P -->|/assets/reconhecedor.worker-*.js| WK[worker: resposta com a própria CSP]
    WK -->|WebAssembly.instantiateStreaming| S2{'wasm-unsafe-eval'?} -->|sim| OK2[MediaPipe reconhecendo]
    P -->|wss://ref.supabase.co| S3{connect-src} -->|wss://*.supabase.co| OK3[Realtime]
```

| Passo | Antes | Depois |
|---|---|---|
| Cabeçalhos da página | só a rewrite; nenhum cabeçalho de segurança | CSP, `nosniff`, `Referrer-Policy` em toda resposta (`/(.*)` casa `/`, as rotas da SPA, `/assets/…`, `/licencas/…`) |
| Script de outra origem injetado | roda | bloqueado (`script-src-elem`), com violação |
| Script em linha alterado | roda | bloqueado; o teste `csp-com-o-hash-do-script` reprova antes do deploy |
| `eval`/`new Function` | permitidos | bloqueados (o WASM continua por `'wasm-unsafe-eval'`) |
| Conexões | qualquer origem | própria, Supabase (`https`/`wss`), obs-websocket local, `blob:` |
| `<iframe>` alheio | permitido | `frame-ancestors 'none'` |

**F5 (lida em 2026-11-28, `vercel.com/docs/project-configuration` → "Static Configuration with vercel.json", seção `headers`, atualizada em 2026-08-14):** `source` é "A pattern that matches each incoming pathname (excluding querystring)", ou seja, o caminho pedido, antes da rewrite; o exemplo da própria página usa `/(.*)` para "a wildcard that matches all routes"; na seção `rewrites`: "precedence is given to the filesystem prior to rewrites being applied". Conclusão: a regra `/(.*)` vale para o `index.html` servido pela rewrite de SPA e para os arquivos de `/assets/` (inclusive o script do worker). No deploy real, **só o responsável** confirma (cabeçalho visto nas ferramentas do navegador).

**F6 (busca nos arquivos instalados, `@mediapipe/tasks-vision` 1.2.3):** `vision_bundle.mjs` (155 990 bytes): 0 `eval(`, 0 `new Function`, 0 `\beval\b`; a única palavra `Function` é `t instanceof Function` (teste de tipo); `importScripts` só no carregador `Mh` (o worker de módulo não o usa; a guarda de rede o cobre); a URL de telemetria `https://odml.pa.googleapis.com/v1/log` existe e continua fora da CSP. `wasm/vision_wasm_module_internal.js` (336 662 bytes): 0 `eval`, 0 `Function`. No build: 0 `eval(` e 0 `new Function` em `index-*.js`, `reconhecedor.worker-*.js`, `vision_bundle-*.js` e `vision_wasm_module_internal-*.js`. O MediaPipe **não** exige `'unsafe-eval'`: a tarefa não para.

**F4:** provada no Chromium 153 com o build e o cabeçalho reais (abaixo); no CEF do OBS e no Safari do iPhone, **só o responsável**.

## Exemplo

- Hash: o texto entre `<script>` e `</script>` do `index.html` (linhas 8–19, com as quebras e espaços) dá SHA-256 base64 `hwrnTq8DYIP/9Al7kWy4dhVIwuxPS1yYt+uU2K7zsMo=`; o `dist/index.html` do build dá o mesmo valor; o `vercel.json` traz `'sha256-hwrnTq8DYIP/9Al7kWy4dhVIwuxPS1yYt+uU2K7zsMo='`.
- Antes: um `<script src="https://cdn.exemplo.test/x.js">` injetado numa cópia do build, servido **sem** CSP, roda (`window.__injetadoRodou === true`, controle da sonda). Depois: a mesma cópia, servida com a CSP do `vercel.json`, não roda, e o Chromium acusa `Loading the script 'https://cdn.exemplo.test/x.js' violates … "script-src 'self' 'sha256-hwrnTq8…' 'wasm-unsafe-eval'"` com um `securitypolicyviolation` de `script-src-elem` em `/entrar` e em `/obs/palco`.
- Com a CSP real, o reconhecedor do `/camera` chega a `reconhecendo` na presença; sem `'wasm-unsafe-eval'`, o worker diz `WebAssembly.instantiateStreaming(): Compiling or instantiating WebAssembly module violates the following Content Security policy directive…` e nunca chega a `reconhecendo`.

## Verificação

- **TDD:** os 4 testes novos rodados antes do `vercel.json`: 4 falham (`expected [] to have a length of 1`), 8 passam; depois: 12 de 12.
- **Testes:** `npx vitest run`: 83 arquivos, 3474 testes (eram 3470); `npx tsc --noEmit`: 0 erros.
- **Sabotagens dos testes** (cópia do repositório em `sdd-e6/t7/copia`, `node_modules` por link; cada sabotagem desfeita antes da próxima; `sha256sum` da cópia igual antes e depois, fora o `.vitest/` gerado; o repositório intacto, conferido por `sha256sum` dos arquivos tocados): 12 de 12 pegas.

| # | Sabotagem | Testes que caem |
|---|---|---|
| T1 | tirar o hash do `script-src` | `csp-com-o-hash-do-script`, `csp-presente` |
| T2 | acrescentar `'unsafe-inline'` a `script-src` | `csp-sem-unsafe`, `csp-presente` |
| T3 | mudar uma letra do script do `index.html` (`'/obs/palcO'`) | `csp-com-o-hash-do-script` |
| T4 | tirar `wss://*.supabase.co` | `csp-cobre-as-origens`, `csp-presente` |
| T5 | tirar o `nosniff` | `csp-presente` |
| T6 | `https:` solto em `img-src` | `csp-sem-unsafe`, `csp-presente` |
| T7 | `https://odml.pa.googleapis.com` em `connect-src` | `csp-sem-unsafe`, `csp-presente` |
| T8 | `blob:` em `worker-src` | `csp-cobre-as-origens`, `csp-presente` |
| T9 | outra origem em `font-src` | `csp-cobre-as-origens`, `csp-presente` |
| T10 | `'unsafe-eval'` no lugar de `'wasm-unsafe-eval'` | `csp-sem-unsafe`, `csp-cobre-as-origens`, `csp-presente` |
| T11 | segunda CSP (`default-src *`) na regra `/assets/(.*)` | `csp-presente`, `cache-so-em-assets` |
| T12 | segundo `<script>` em linha no `index.html` | `csp-com-o-hash-do-script` |

- **Conferência no Chromium 153.0.8010.12** (headless, `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream --autoplay-policy=no-user-gesture-required`; tudo em `sdd-e6/t7/`, fora do repositório). Build: `vite build --outDir sdd-e6/t7/dist` com `VITE_SUPABASE_URL=https://exemplo.supabase.co` e chave de mentira na linha de comando (o `tsc` roda à parte no `npm run check`). Servidor estático próprio (`csp.cjs`) que lê o `vercel.json` do repositório, casa os `source` com o mesmo conversor do teste, aplica todas as regras de `headers` que casam o caminho pedido e serve o arquivo existente antes da rewrite (F5). Supabase falso da E5 (REST, Auth, rpc e Storage assinado por interceptação em `exemplo.supabase.co`) e o **Realtime real**: o navegador abre o `WebSocket` nativo para `wss://exemplo.supabase.co`, mandado pelo `--host-resolver-rules` a um servidor TLS local com certificado próprio (`--ignore-certificate-errors`), com o protocolo Phoenix da E5; obs-websocket falso em TCP em `127.0.0.1` (da E3). Escuta: `securitypolicyviolation` em cada página (script de início) e no worker (`worker.evaluate` assim que nasce), problemas `ContentSecurityPolicyIssue` do DevTools (`Audits`) e mensagens de CSP no console das páginas e do worker.
  - **Conferência real: 29 OK, 0 ERR.** `/entrar`; `/painel` com a conta admin em todas as abas (Episódios, Biblioteca, Cenas, Gestos, Membros, Ao vivo), prévia de imagem carregada e prévia de som tocando por URL assinada, Realtime conectado; `/obs/palco` pareado, com o script em linha rodando (classe `palco`), obs-websocket identificado em `ws://127.0.0.1`, som tocado de verdade (`played > 0`, "Último: 🎵 aplauso ✓" no `/controle`) e aviso com imagem por URL assinada; `/camera` pareada, vídeo chegando ao `/obs/camera` (classe `obs-camera`); `/controle` seguindo o modo teste; gestos ligados, worker criado e o **reconhecedor real (MediaPipe no worker) em `reconhecendo`** na presença; a resposta do script do worker com a CSP e o `nosniff`; as seis rotas com CSP, `nosniff` e `Referrer-Policy`; **nenhum `securitypolicyviolation`, nenhum problema de CSP do DevTools e nenhuma mensagem de CSP no console**, nas páginas e no worker; nenhum erro de console.
  - **Sabotagens da conferência (5 de 5 pegas, mais o controle da sonda):** `sem-hash` (CSP sem o hash): o script em linha não roda em `/obs/palco` (sem a classe `palco`) e há violação `script-src-elem` (`inline`); `sem-wss` (`connect-src` sem `wss://*.supabase.co`): o painel abre pelo REST, nenhuma conexão chega ao retransmissor e há violação `connect-src` para `wss://exemplo.supabase.co/realtime/v1/websocket…`; `injetado` (cópia do build com `<script src="https://cdn.exemplo.test/x.js">`): não roda e há violação `script-src-elem`; `injetado-sem-csp` (controle): sem a CSP o mesmo script roda e nenhuma violação aparece (a escuta só acusa o que a CSP bloqueia); `sem-wasm` (sem `'wasm-unsafe-eval'`): o reconhecedor nunca chega a `reconhecendo` e o console do worker acusa a CSP no `WebAssembly.instantiateStreaming()`.
  - **Achado do método (corrigido na própria conferência):** a primeira versão usava o `routeWebSocket` do Playwright, como os roteiros da E5. Ele troca o `globalThis.WebSocket` da página por um falso injetado (`WebSocketMock`), ao qual a CSP não se aplica: com ele, `connect-src` sem o Supabase ainda "conectava". Trocado pelo `WebSocket` nativo com o servidor TLS local; só depois disso a sabotagem `sem-wss` passou a cair e a conferência real foi refeita (29/0). Consequência para a leitura das conferências anteriores: elas não provavam nada sobre a CSP do Realtime (nem precisavam: não havia CSP).
  - **Observação:** a violação de WASM no worker aparece só no console (nem `securitypolicyviolation` capturado nem problema do DevTools no Chromium 153); por isso a escuta do console das páginas e do worker faz parte da asserção "nenhuma violação".
- **Varreduras:** `dist/index.html` com um único script em linha e o mesmo hash da fonte; o bundle sem `eval(`, `new Function`, `createElement("style")` nem `insertRule`; nenhum `data:image` usado pelo app (só um texto do `auth-js` para MFA, não usado); `grep -rn "vercel.json#L" docs`: as âncoras antigas apontam para as linhas 1–9 (o arquivo cresceu de 9 para 20 linhas, nenhuma encolheu).
- **Dupla verificação:** V1 = TDD + testes + sabotagens dos testes (12/12) + `tsc` (limpa); V2 = outra abordagem, o navegador com o build e os cabeçalhos reais, mais as sabotagens da conferência (5/5 e o controle) e as varreduras do build (limpa, depois de trocar o `routeWebSocket` pelo `WebSocket` nativo). As rodadas de revisão independente são do agente principal.

**Revisão independente, rodada 1** (`sdd-e6/rev-t7/relatorio.txt`): spec ✅; código, testes e conferência no navegador aprovados; 0 críticos; 7 sabotagens próprias do revisor, diferentes de T1–T12, todas pegas (regra trocada por `/((?!assets/).*)`, `Referrer-Policy: no-referrer`, `<script type="module">` em linha, sem `frame-ancestors`, `'unsafe-inline'` em `style-src`, um espaço a mais no script, `ws://localhost:*` a mais); sonda extra: `ws://127.0.0.1:*` não libera `http://127.0.0.1` no Chromium. Achados: **I1** (CSS personalizado do OBS) e **I2** (Vercel Toolbar), só de registro, entram em Riscos, marcados para o guia da Tarefa 8 (o guia "Registro e checklist (E6)" é da T8; a seção não é criada aqui); **N1** (texto do TURN) e **N2** (Safari anterior ao 16 como ponto da F4) corrigidos em Riscos; **N3** `sha256Base64` passa do import disfarçado de `node:crypto` ao `crypto.subtle.digest` global.

**Reconferência pontual da correção** (documentação e teste): `npx vitest run src/app/implantacao.test.ts` 12/12; `npx tsc --noEmit` 0; as sabotagens T1, T3 e T12 refeitas na cópia com o teste novo derrubam o `csp-com-o-hash-do-script` (e T1 também o `csp-presente`); `check-docs` e `check-doc-secrets` 0 erros; `npm run check` completo por último, 0 erros.

Nits corrigidos (não zeram a contagem): N1, N2 e N3 da revisão (acima).

## Riscos

- **Só o responsável:** o cabeçalho no deploy real da Vercel (F5; ver nas ferramentas do navegador a CSP em `/painel` e em `/assets/reconhecedor.worker-*.js`) e o comportamento no CEF do OBS e no Safari do iPhone (F4). Um CEF antigo sem suporte a `'wasm-unsafe-eval'` bloquearia o reconhecedor no `/obs/camera` (reconhecer no computador); o mesmo vale para o Safari anterior ao 16 no `/camera` do iPhone (reconhecer no celular é o padrão): a versão do Safari do celular e a do CEF do OBS entram como pontos da conferência F4 (revisão, N2). A escolha seria a do responsável, nunca `'unsafe-eval'` sem decisão.
- `VITE_SUPABASE_URL` precisa ser um `https://<ref>.supabase.co`: domínio próprio do Supabase, fonte hospedada em outro lugar ou qualquer serviço novo chamado por `fetch`/`WebSocket` exigem mudar a CSP (e o teste). O ICE do WebRTC (STUN e o TURN opcional de `VITE_TURN_URL`) **não** passa por `connect-src` e não depende da CSP; só um serviço de sinalização em outra origem exigiria mudança (a sinalização do app vai pelo Realtime do Supabase, já coberto) (revisão, N1).
- Mudar o `<script>` em linha do `index.html` exige atualizar o hash; o `csp-com-o-hash-do-script` reprova até lá (é o objetivo).
- `data:`/`blob:` em `img-src` e `blob:` em `media-src` vêm da D12 e hoje não são usados; fechá-los é decisão do responsável (entra na lista do fim da etapa).
- `wss://*.supabase.co` é necessário no Chromium 153 (sem ele o Realtime não conecta, sabotagem `sem-wss`), mesmo com `https://*.supabase.co` presente.
- **CSS personalizado da Fonte de navegador do OBS bloqueado (revisão, I1; a entrar no guia da Tarefa 8):** o obs-browser injeta o campo "CSS personalizado" (padrão `body { background-color: rgba(0, 0, 0, 0); margin: 0px auto; overflow: hidden; }`) criando um `<style>` no `<head>`; com esta CSP o `<style>` cai em `style-src` (sem `'unsafe-inline'`) e é bloqueado, com violação `style-src-elem` no console (sonda do revisor, `sdd-e6/rev-t7/sonda-obs-css.cjs`: com a CSP o `overflow` do `body` fica `visible`; sem ela, `hidden`). Nada do visual quebra (o `base.css` já zera a margem, deixa o fundo transparente em `html.palco`/`html.obs-camera` e esconde o estouro da câmera), mas qualquer CSS posto no campo é ignorado em silêncio e a conferência F4 veria uma "violação". **Orientação:** em `/obs/palco` e `/obs/camera`, deixar o campo "CSS personalizado" da Fonte **vazio**. Alternativa (muda a D12, decisão do responsável): acrescentar a `style-src` o `'sha256-…'` do CSS padrão do OBS; nunca `'unsafe-inline'`.
- **Vercel Toolbar nos deploys de Preview (revisão, I2; a entrar no guia da Tarefa 8):** a Vercel injeta a barra de ferramentas (scripts, estilos e `<iframe>` de `vercel.live`) nos Previews; com esta CSP ela é bloqueada e o console mostra violações que não são do app (não verificado em deploy real; pela documentação da Vercel). **Orientação:** conferir a CSP (F5) em Production ou desligar a toolbar no projeto; **não** acrescentar `vercel.live` à CSP.
- A conferência usou o Supabase falso (Realtime real em TLS local, REST interceptado); o Supabase real e o login com Google ficam para a conferência real do responsável.
