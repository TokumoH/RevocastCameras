import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import type { FluxoDeVideo } from '../../domains/captura/portas'

/**
 * O vídeo de um fluxo que a rota já tem (N3 do VER-056; PLA-006, D13): a prévia do `/camera` (o fluxo da própria câmera,
 * sem segundo `getUserMedia`) e o vídeo recebido do `/obs/camera` eram dois componentes iguais (`Previa` e
 * `VideoRecebido`). Regras de um lugar só:
 * - **fluxo só por `srcObject`**, por `ref`, nunca por URL (nenhum `src`); solto (`null`) ao trocar o fluxo e ao sair;
 * - `muted`, `autoPlay` e `playsInline` (o iPhone toca dentro da página, sem tela cheia); sem `controls` (na Fonte do OBS
 *   os controles iriam ao ar);
 * - a classe vem de quem usa (`previa-da-camera`, `video-da-obs-camera`), com o estilo de cada rota em `base.css`.
 * O `<video>` que lê quadros para os gestos não é este: fica fora do DOM (`quadrosDeVideo.ts`, D10).
 */
export function VideoDoFluxo({ fluxo, className }: { fluxo: FluxoDeVideo; className: string }): ReactNode {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current
    if (video === null) return
    video.srcObject = fluxo as unknown as MediaStream // o adaptador guarda o `MediaStream` atrás do tipo opaco (D1 do PLA-005)
    return () => {
      video.srcObject = null
    }
  }, [fluxo])
  return <video ref={ref} className={className} autoPlay muted playsInline />
}
