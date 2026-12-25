import { useEffect, useState } from 'react';
import type { AppInfo } from '../../../shared/ipc';

let cached: AppInfo | null = null;

export function useAppInfo(): AppInfo | null {
  const [info, setInfo] = useState(cached);
  useEffect(() => {
    if (cached) return;
    void window.isobath.app.info().then((result) => {
      if (result.ok) setInfo((cached = result.value));
    });
  }, []);
  return info;
}
