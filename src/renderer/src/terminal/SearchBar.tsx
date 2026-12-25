import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SearchResult, TerminalSession } from './session';

export function SearchBar({ session, result }: { session: TerminalSession; result: SearchResult }) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  const count = !query ? '' : result.total === 0 ? 'Не найдено' : `${result.current || '–'} из ${result.total}`;

  return (
    <form
      className="find"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        session.find(query, 'previous');
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') session.closeSearch();
        if (event.key === 'Enter' && event.shiftKey) {
          event.preventDefault();
          session.find(query, 'next');
        }
      }}
    >
      <input
        ref={input}
        value={query}
        placeholder="Найти в терминале"
        aria-label="Найти в терминале"
        onChange={(event) => {
          setQuery(event.target.value);
          session.find(event.target.value, 'typing');
        }}
      />
      <span className="count" role="status">
        {count}
      </span>
      <button type="submit" className="icon-btn" title="Выше, Enter" aria-label="Предыдущее совпадение">
        <ChevronUp className="i" aria-hidden="true" />
      </button>
      <button type="button" className="icon-btn" title="Ниже, Shift+Enter" aria-label="Следующее совпадение" onClick={() => session.find(query, 'next')}>
        <ChevronDown className="i" aria-hidden="true" />
      </button>
      <button type="button" className="icon-btn" title="Закрыть, Esc" aria-label="Закрыть поиск" onClick={() => session.closeSearch()}>
        <X className="i" aria-hidden="true" />
      </button>
    </form>
  );
}
