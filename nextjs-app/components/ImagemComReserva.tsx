'use client'

import { useState } from 'react'
import type { ImageProps } from 'next/image'
import { AppImage } from '@/components/AppImage'

const RESERVA = '/assets/hero_farm.webp'

/** AppImage que troca para a imagem padrão do site quando a foto não carrega. */
export function ImagemComReserva({ src, alt, ...props }: ImageProps) {
  const [falhou, setFalhou] = useState<ImageProps['src'] | null>(null)
  return <AppImage {...props} alt={alt} src={falhou === src ? RESERVA : src} onError={() => setFalhou(src)} />
}
