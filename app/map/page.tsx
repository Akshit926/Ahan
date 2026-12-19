'use client';

import dynamic from 'next/dynamic';

const CityMap = dynamic(() => import('@/components/city-map'), { ssr: false, loading: () => <div className="grid h-full place-items-center text-[12px] text-muted-foreground">Loading map…</div> });

export default function MapPage() {
  return <div className="h-[calc(100dvh-48px)]"><CityMap /></div>;
}
