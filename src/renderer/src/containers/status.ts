import type { Container } from '../../../shared/containers';
import { plural } from '../lib/text';

const UNITS: Record<string, [string, string, string]> = {
  second: ['секунду', 'секунды', 'секунд'], minute: ['минуту', 'минуты', 'минут'], hour: ['час', 'часа', 'часов'], day: ['день', 'дня', 'дней'],
  week: ['неделю', 'недели', 'недель'], month: ['месяц', 'месяца', 'месяцев'], year: ['год', 'года', 'лет'],
};

/** «3 hours» → «3 часа», «About a minute» → «минуту». Незнакомое не показываем. */
export function timeWords(text: string): string {
  const match = /^(\d+|About an?|Less than a) (second|minute|hour|day|week|month|year)s?$/i.exec(text);
  const unit = UNITS[match?.[2]?.toLowerCase() ?? ''];
  if (!match || !unit) return '';
  const n = Number(match[1]);
  if (!n) return match[1]?.startsWith('Less') ? `меньше ${unit[1]}` : unit[0];
  return `${n} ${plural(n, ...unit)}`;
}

export type Mood = 'good' | 'bad' | 'off';

/** Состояние словами и то, насколько оно требует внимания. */
export function describeContainer({ state, health, exitCode, since }: Container): { mood: Mood; title: string; note: string } {
  const time = timeWords(since);
  const ago = time && `${time} назад`;
  switch (state) {
    case 'running':
      if (health === 'unhealthy') return { mood: 'bad', title: 'Не отвечает на проверку', note: time && `работает ${time}` };
      return { mood: 'good', title: health === 'starting' ? 'Запускается' : 'Работает', note: time };
    case 'restarting':
      return { mood: 'bad', title: 'Перезапускается по кругу', note: exitCode ? `код ${exitCode}` : '' };
    case 'exited':
      /* 137 и 143 – его остановили снаружи: docker stop, а не ошибка внутри. */
      if (exitCode && exitCode !== 137 && exitCode !== 143) return { mood: 'bad', title: `Упал с кодом ${exitCode}`, note: ago };
      return { mood: 'off', title: 'Остановлен', note: ago };
    case 'paused':
      return { mood: 'off', title: 'На паузе', note: time };
    case 'created':
      return { mood: 'off', title: 'Ещё не запускался', note: ago };
    case 'dead':
      return { mood: 'bad', title: 'Сломан', note: ago };
    case 'removing':
      return { mood: 'off', title: 'Удаляется', note: '' };
    case 'unknown':
      return { mood: 'off', title: 'Состояние неизвестно', note: '' };
  }
}

/** Управляющие знаки и цвета терминала в журнале только мешают. */
export const cleanLog = (text: string): string => text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n').replace(/[\0-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '');
