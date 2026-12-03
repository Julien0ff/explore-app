import { useState } from 'react';
import { EyeSlash, Globe } from '@phosphor-icons/react';
import { faviconOf, isInternal } from '../lib/url';
import { Compass } from './Compass';

export function Favicon({ url, loading, isPrivate, size = 16 }: { url: string; loading?: boolean; isPrivate?: boolean; size?: number }) {
  const src = faviconOf(url);
  const [failed, setFailed] = useState<string | null>(null);
  if (loading) return <Compass size={size} spinning className="text-muted" />;
  if (isPrivate) return <EyeSlash size={size - 2} className="text-muted" />;
  if (isInternal(url)) return <Compass size={size} className="text-muted" />;
  if (!src || failed === src) return <Globe size={size - 2} className="text-faint" />;
  return <img src={src} width={size} height={size} alt="" className="rounded-[3px]" onError={() => setFailed(src)} draggable={false} />;
}
