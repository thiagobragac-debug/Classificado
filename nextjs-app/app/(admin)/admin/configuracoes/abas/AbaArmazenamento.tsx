'use client'

import { FieldGroup } from '../campos'

export default function AbaArmazenamento({ get, set }: {
  get: (key: string, fallback?: string) => string
  set: (key: string, value: string) => void
}) {
  return (
    <div className="cfg-fields">
      <p className="cfg-section-title">🗄️ Política de Retenção de Mídia</p>

      <div className="cfg-info-box">
        <h4>Política de 6 meses</h4>
        <p>
          Mídias de anúncios cancelados ou arquivados há mais de 180 dias são
          processadas diariamente. Avatares e documentos KYC estão blindados
          e nunca são excluídos automaticamente.
        </p>
      </div>

      <FieldGroup label="Fotos de anúncios antigos">
        <select
          className="adm-select"
          value={get('retention_strategy', 'metadata')}
          onChange={e => set('retention_strategy', e.target.value)}
        >
          <option value="metadata">Apagar as fotos e guardar os dados do anúncio</option>
          <option value="cold_storage">Manter as fotos onde estão</option>
        </select>
      </FieldGroup>

    </div>
  )
}
