'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Countdown from './Countdown';

/** Contagem da página do leilão: ao zerar, busca o estado novo no servidor. */
export default function ContagemLeilao({ data }: { data: string }) {
  const router = useRouter();
  const aoZerar = useCallback(() => router.refresh(), [router]);
  return <Countdown targetDateStr={data} onExpire={aoZerar} />;
}
