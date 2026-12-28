import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface Props {
  icon: LucideIcon;
  title: string;
  text: string;
  bad?: boolean;
  children?: ReactNode;
}

/** Вместо содержимого: что случилось и что можно сделать. */
export function Empty({ icon: Icon, title, text, bad = false, children }: Props) {
  return (
    <div className={`empty${bad ? ' bad' : ''}`} role={bad ? 'alert' : undefined}>
      <Icon className="i" aria-hidden="true" />
      <h2>{title}</h2>
      <p>{text}</p>
      {children && <div className="acts">{children}</div>}
    </div>
  );
}
