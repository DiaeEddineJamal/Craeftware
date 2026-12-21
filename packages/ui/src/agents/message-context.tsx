'use client';
// beui.dev/components/agents/message (MIT, © 2026 Saurabh Chauhan; registry https://beui.dev/r/message.json,
// checked 2026-12-21): copied as published. "start" and "end" are already logical sides.

import { createContext } from 'react';

export type MessageSide = 'start' | 'end';

export const MessageSideContext = createContext<MessageSide | undefined>(undefined);
