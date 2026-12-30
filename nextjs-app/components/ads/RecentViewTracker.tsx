'use client';

import { useEffect } from 'react';
import { useRecentViews } from '@/lib/hooks/useRecentViews';

export function RecentViewTracker({ ad }: { ad: { id: string } }) {
  const { recordView } = useRecentViews();

  useEffect(() => {
    if (ad && ad.id) {
      recordView(ad);
    }
  }, [ad, recordView]);

  return null;
}
