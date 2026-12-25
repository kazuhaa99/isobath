import { Ellipsis } from 'lucide-react';
import { type CSSProperties, type ReactNode, useId } from 'react';

interface Item {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
}

/** Меню строки. Открывает и закрывает его сам браузер: Esc, щелчок мимо и возврат фокуса уже есть. */
export function Menu({ label, items }: { label: string; items: Item[] }) {
  const id = useId().replace(/[^\w-]/g, '');
  const anchor = `--menu-${id}`;
  return (
    <>
      <button type="button" className="icon-btn" popoverTarget={id} aria-label={label} title={label} style={{ anchorName: anchor } as CSSProperties}>
        <Ellipsis className="i" aria-hidden="true" />
      </button>
      <div id={id} popover="auto" className="menu" style={{ positionAnchor: anchor } as CSSProperties}>
        {items.map((item) => (
          <button key={item.label} type="button" popoverTarget={id} popoverTargetAction="hide" onClick={item.onSelect}>
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>
    </>
  );
}
