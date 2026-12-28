import { Check, Moon, Sun } from 'lucide-react';
import type { Appearance } from '../../../shared/ipc';
import { setAppearance, useAppearance, useDark } from '../lib/appearance';
import { Menu } from './Menu';

const THEMES: [Appearance['theme'], string][] = [['system', 'Как в системе'], ['light', 'Светлая тема'], ['dark', 'Тёмная тема']];

export function AppearanceMenu() {
  const { theme, animated } = useAppearance();
  const dark = useDark();
  const mark = (on: boolean) => (on ? <Check className="i" aria-hidden="true" /> : <span className="i" />);
  return (
    <div className="look">
      <Menu
        label="Оформление"
        icon={dark ? <Moon className="i" aria-hidden="true" /> : <Sun className="i" aria-hidden="true" />}
        items={[
          ...THEMES.map(([key, label]) => ({ label, icon: mark(theme === key), checked: theme === key, onSelect: () => setAppearance({ theme: key }) })),
          { label: 'Живой фон', icon: mark(animated), checked: animated, onSelect: () => setAppearance({ animated: !animated }) },
        ]}
      />
    </div>
  );
}
