import { useVoltarFecha } from '@/lib/telas/voltar-fecha'
import { prenderTab } from '@/lib/telas/prender-tab'
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'

type Campo = Dispatch<SetStateAction<string>>

/** Foco, Esc e Tab da janela de pagamento. Devolve a ref da caixa. */
export function useJanela({ loading, trocandoCartao, trocaOcupada, fecharTroca, onClose }: {
  loading: boolean; trocandoCartao: boolean; trocaOcupada: boolean; fecharTroca: () => void; onClose: () => void
}) {
  // F59: o modal não era um diálogo para tecnologia assistiva (sem role/aria-modal, sem foco inicial,
  // sem Esc). Foco no diálogo ao abrir (tabIndex -1) e Esc fecha -- exceto durante o envio do
  // pagamento, quando o botão de fechar também fica desabilitado (não dá para abandonar a meio).
  const dialogRef = useRef<HTMLDivElement>(null)
  // A troca de cartão abre por cima: o voltar fecha só ela, e nada enquanto ela cobra.
  useVoltarFecha(true, () => {
    if (!trocandoCartao) return onClose()
    fecharTroca()
    return false
  }, trocandoCartao ? trocaOcupada : loading)
  useEffect(() => {
    dialogRef.current?.focus()
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading && !trocandoCartao) onClose()
      prenderTab(e, dialogRef.current)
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
        const [{ data: perfil }, { data: nome }, { data: privado }] = await Promise.all([
          sb.from('profiles').select('city, state').eq('id', userId).maybeSingle(),
          sb.rpc('meu_nome'),
          sb.from('user_secrets').select('document_number, zip_code, street, number, neighborhood, phone_whatsapp').eq('id', userId).maybeSingle(),
        ])
        if (cancelado) return
        const preencher = (valor: unknown, set: Campo) => {
          if (typeof valor === 'string' && valor.trim()) set(atual => atual || valor.trim())
        }
        preencher(nome, setName)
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
