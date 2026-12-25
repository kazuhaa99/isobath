import { useEffect, useState } from 'react';

const left = (until: number): number => Math.max(1, Math.ceil((until - Date.now()) / 1000));

/** Секунды до настоящей следующей попытки: время приходит из основного процесса. */
export function Countdown({ until }: { until: number }) {
  const [seconds, setSeconds] = useState(() => left(until));

  useEffect(() => {
    setSeconds(left(until));
    const timer = setInterval(() => setSeconds(left(until)), 250);
    return () => clearInterval(timer);
  }, [until]);

  return <span className="num">{seconds} с</span>;
}
