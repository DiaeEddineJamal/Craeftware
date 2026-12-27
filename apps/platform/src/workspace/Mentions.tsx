/*
 * Typing @ in the message box (DECISIONS.md D116, D156): the two AIs, then the project's files by name. A
 * file picked stays in the text as @path; the server sends the path only.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api';
import { CHATS } from './chats';

/** An AI named in a message; `@claude.md` or `@codex/…` is a file. The server reads them the same way. */
export const AI_MENTION = /(@(?:claude|codex)\b(?![./\\-]\w))/gi;
/** The @word being typed at the end of the text. */
const TYPING = /(?:^|\s)@([^\s@"]*)$/;

export function useMentions(
  projectId: string,
  ais: { name: string; description: string }[],
  text: string,
  onText: (text: string) => void,
) {
  const typed = TYPING.exec(text)?.[1];
  const files = useQuery({
    queryKey: ['paths', projectId, typed],
    queryFn: () => api<string[]>(`/api/projects/${projectId}/atelier/paths?q=${encodeURIComponent(typed!)}`),
    // from the @ alone, so the project's files are listed by the time a name is typed
    // a chat has no project to name files of (D198)
    enabled: typed !== undefined && projectId !== CHATS,
    staleTime: 10_000,
    placeholderData: (before) => before,
  });
  const matches =
    typed === undefined
      ? []
      : [
          ...ais.filter((x) => x.name.toLowerCase().includes(typed.toLowerCase())),
          ...(typed && Array.isArray(files.data) ? files.data : []).map((name) => ({ name, description: '' })),
        ];
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);
  const last = useRef(text);
  useEffect(() => {
    if (last.current === text) return;
    last.current = text;
    setActive(0);
    setClosed(false);
  }, [text]);
  const open = matches.length > 0 && !closed;
  const at = Math.min(active, matches.length - 1);
  const pick = (name: string) => onText(text.replace(/@[^\s@"]*$/, () => `@${/\s/.test(name) ? `"${name}"` : name} `));
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return;
    if (e.key === 'ArrowDown') setActive((at + 1) % matches.length);
    else if (e.key === 'ArrowUp') setActive((at - 1 + matches.length) % matches.length);
    else if (e.key === 'Enter' || e.key === 'Tab') pick(matches[at]!.name);
    else if (e.key === 'Escape') setClosed(true);
    else return;
    e.preventDefault();
  };
  return { open, matches, active: at, onKeyDown, pick };
}
