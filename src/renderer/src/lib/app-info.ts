import { useEffect, useState } from 'react';
import type { AppInfo } from '../../../shared/ipc';

let cached: AppInfo | null = null;

/* Спрашиваем сразу при запуске, как и список серверов: к первой форме ответ уже есть. */
const asked = window.isobath.app.info().then((result) => { if (result.ok) cached = result.value; });

export function useAppInfo(): AppInfo | null {
  const [info, setInfo] = useState(cached);
  useEffect(() => { if (!cached) void asked.then(() => setInfo(cached)); }, []);
  return info;
}
