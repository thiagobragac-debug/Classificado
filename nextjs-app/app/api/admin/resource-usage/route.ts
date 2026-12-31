import { NextResponse } from 'next/server'
import { exigirAdmin } from '@/lib/seguranca/exigir-admin'
import { createAdminClient } from '@/lib/supabase-admin'

// Alimenta o bloco "Uso de Recursos" em /admin (app/(admin)/admin/page.tsx) —
// números reais de tamanho de banco/storage, direto do Postgres/Supabase
// Storage, via as duas funções da migration 20260907231500_admin_uso_recursos.
type UsoDoBanco = { total_bytes?: number; total_rows?: number; tables?: unknown[] }

export async function GET() {
  const { erro } = await exigirAdmin()
  if (erro) return erro

  const admin = createAdminClient()
  const [dbRes, storageRes] = await Promise.all([
    admin.rpc('admin_db_usage').single(),
    admin.rpc('admin_storage_usage'),
  ])

  if (dbRes.error) return NextResponse.json({ error: 'Falha ao ler uso do banco: ' + dbRes.error.message }, { status: 500 })
  if (storageRes.error) return NextResponse.json({ error: 'Falha ao ler uso de armazenamento: ' + storageRes.error.message }, { status: 500 })

  const buckets = (storageRes.data || []) as { bucket_id: string; bytes: number; object_count: number }[]
  const storageTotalBytes = buckets.reduce((acc, b) => acc + Number(b.bytes || 0), 0)

  return NextResponse.json({
    dbTotalBytes: Number((dbRes.data as UsoDoBanco | null)?.total_bytes || 0),
    dbTotalRows: Number((dbRes.data as UsoDoBanco | null)?.total_rows || 0),
    dbTables: (dbRes.data as UsoDoBanco | null)?.tables || [],
    storageTotalBytes,
    storageBuckets: buckets,
  })
}
