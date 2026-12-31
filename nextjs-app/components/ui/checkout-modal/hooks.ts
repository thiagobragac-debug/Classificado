import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'

type Campo = Dispatch<SetStateAction<string>>

/** Foco, Esc e Tab da janela de pagamento. Devolve a ref da caixa. */
export function useJanela({ loading, trocandoCartao, onClose }: { loading: boolean; trocandoCartao: boolean; onClose: () => void }) {
  // F59 (auditoria 12/out/2026): o modal não era um diálogo para tecnologia
  // assistiva (sem role/aria-modal, sem foco inicial, sem Esc). Foco no diálogo ao
  // abrir (tabIndex -1) e Esc fecha -- exceto durante o envio do pagamento, quando o
  // botão de fechar também fica desabilitado (não dá para abandonar a meio).
  const dialogRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    dialogRef.current?.focus()
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading && !trocandoCartao) onClose()
      // Tab não pode sair para a página que está atrás da janela de pagamento.
      const caixa = dialogRef.current
      if (e.key !== 'Tab' || !caixa) return
      const itens = [...caixa.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])')]
        .filter(el => el.offsetParent !== null && el.tabIndex >= 0)
      if (!itens.length) return
      const atual = document.activeElement
      const alvo = e.shiftKey ? itens[0] : itens[itens.length - 1]
      if (atual === alvo || atual === caixa && e.shiftKey || !caixa.contains(atual)) {
        e.preventDefault()
        ;(e.shiftKey ? itens[itens.length - 1] : itens[0]).focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [loading, onClose, trocandoCartao])

  return dialogRef
}

/** Preenche os dados de cobrança com o que a pessoa já informou no cadastro. */
export function usePreencherDoCadastro(userId: string | undefined, { setName, setCity, setState, setDoc, setPhone, setCep, setStreet, setAddressNumber, setNeighborhood }: Record<'setName' | 'setCity' | 'setState' | 'setDoc' | 'setPhone' | 'setCep' | 'setStreet' | 'setAddressNumber' | 'setNeighborhood', Campo>) {
  // O cadastro já pede nome, CPF, telefone e endereço: aproveita o que a
  // pessoa já informou, sem sobrescrever o que ela digitar aqui.
  useEffect(() => {
    if (!userId) return
    let cancelado = false
    ;(async () => {
      try {
        const { getSupabase } = await import('@/lib/supabase')
        const sb = getSupabase()
        const [{ data: perfil }, { data: privado }] = await Promise.all([
          sb.from('profiles').select('name, city, state').eq('id', userId).maybeSingle(),
          sb.from('user_secrets').select('document_number, zip_code, street, number, neighborhood, phone_whatsapp').eq('id', userId).maybeSingle(),
        ])
        if (cancelado) return
        const preencher = (valor: unknown, set: Campo) => {
          if (typeof valor === 'string' && valor.trim()) set(atual => atual || valor.trim())
        }
        preencher(perfil?.name, setName)
        preencher(perfil?.city, setCity)
        if (typeof perfil?.state === 'string' && perfil.state.trim().length === 2) preencher(perfil.state.toUpperCase(), setState)
        preencher(privado?.document_number, setDoc)
        preencher(privado?.phone_whatsapp, setPhone)
        preencher(privado?.zip_code, setCep)
        preencher(privado?.street, setStreet)
        preencher(privado?.number, setAddressNumber)
        preencher(privado?.neighborhood, setNeighborhood)
      } catch {
        // sem os dados do cadastro, o formulário segue em branco como antes
      }
    })()
    return () => { cancelado = true }
    // As funções de estado são estáveis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])
}
