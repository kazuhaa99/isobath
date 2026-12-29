import { Ellipsis } from 'lucide-react';
import { type CSSProperties, type ReactNode, useId } from 'react';

interface Item {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  /** Для пунктов, которые включают и выключают. */
  checked?: boolean;
}

/** Меню строки. Открывает и закрывает его сам браузер: Esc, щелчок мимо и возврат фокуса уже есть. */
export function Menu({ label, items, icon }: { label: string; items: Item[]; icon?: ReactNode }) {
  const id = useId().replace(/[^\w-]/g, '');
  const anchor = `--menu-${id}`;
  return (
    <>
      <button type="button" className="icon-btn" popoverTarget={id} aria-label={label} title={label} style={{ anchorName: anchor } as CSSProperties}>
        {icon ?? <Ellipsis className="i" aria-hidden="true" />}
      </button>
      <div id={id} popover="auto" className="menu" style={{ positionAnchor: anchor } as CSSProperties}>
        {items.map((item) => (
          <button key={item.label} type="button" popoverTarget={id} popoverTargetAction="hide" aria-pressed={item.checked} onClick={item.onSelect}>
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>
    </>
  );
}
