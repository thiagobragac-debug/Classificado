import { useState } from 'react'

/** Envio em andamento. Mora no formulário, e não na etapa das fotos: quem volta e avança encontra o envio como estava. */
export function useEnvioDeMidia() {
  const [uploadingCount, setUploadingCount] = useState(0)
  const [porcento, setPorcento] = useState(0)
  const [uploadingVideo, setUploadingVideo] = useState(false)
  return { uploadingCount, setUploadingCount, porcento, setPorcento, uploadingVideo, setUploadingVideo }
}
