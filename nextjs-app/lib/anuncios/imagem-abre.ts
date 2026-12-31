/** O navegador consegue abrir o arquivo como imagem? O nome e o tipo não provam: um texto ".jpg" passava. */
export function imagemAbre(arquivo: File): Promise<boolean> {
  return new Promise(resolve => {
    const leitor = new FileReader()
    leitor.onerror = () => resolve(false)
    leitor.onload = () => {
      const img = new Image()
      img.onload = () => resolve(img.naturalWidth > 0)
      img.onerror = () => resolve(false)
      img.src = String(leitor.result)
    }
    leitor.readAsDataURL(arquivo)
  })
}
