import { lerVersao, type Versao } from '../domains/aovivo/checklist'

/** Embutida no build pelo `define` do Vite (`vite.config.ts`, `versaoDoBuild`): o texto da versão, ou `local`. */
declare const __VERSAO_DO_APP__: string

/**
 * A versão do app desta página (PLA-007, D7): os 7 primeiros caracteres do commit do deploy na Vercel, ou `local` (fora
 * da Vercel, no `vite dev` e nos testes). Relida por `lerVersao`, a mesma forma fechada que a presença e o estado no ar
 * exigem; sem o `define` (uma ferramenta que não passa pelo Vite) ou fora da forma → `local`, nunca um `ReferenceError`.
 */
export const VERSAO_DO_APP: Versao = versaoDaPagina(typeof __VERSAO_DO_APP__ === 'string' ? __VERSAO_DO_APP__ : null)

/** A versão embutida relida na forma fechada (`lerVersao`); qualquer outra coisa → `local` (revisão da T4, N2: testável sem o `define`). */
export function versaoDaPagina(embutida: unknown): Versao {
  return lerVersao(embutida) ?? 'local'
}
