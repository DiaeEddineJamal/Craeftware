/*
 * Chat on the page (DECISIONS.md D198): its conversations are read and sent as a project's, under `CHATS`, and have
 * addresses of their own.
 */
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import { api } from '@/api';

/** In the place of a project's id (server/chats.ts). */
export const CHATS = 'c4a75c4a75c4';

/** Where a conversation is, or a new one of its place: a project's in Code, the others in Chat. */
export const convPath = (projectId: string, cid?: string) =>
  `${projectId === CHATS ? '/chat' : `/atelier/${projectId}`}${cid ? `/${cid}` : ''}`;

export type ArtifactKind = 'document' | 'word' | 'pdf' | 'slides' | 'sheet' | 'page' | 'drawing' | 'table' | 'code';
/** What one can be taken as (D199). */
export type Format = 'docx' | 'pdf' | 'pptx' | 'xlsx' | 'csv' | 'md' | 'html' | 'svg' | 'png' | 'source';
export type Look = {
  page?: string;
  sheets?: {
    name: string;
    rtl: boolean;
    totals: boolean;
    /** Rows there are after those here. */
    more?: number;
    head: string[];
    rows: { text: string; number?: true; bold?: true; formula?: string }[][];
  }[];
};
export type Artifact = {
  id: string;
  path: string;
  kind: ArtifactKind;
  title: string;
  /** The file it is, `report.docx`; what it is made from is `path`. */
  name: string;
  /** What it is first, then what else. */
  formats: Format[];
  updatedAt: string;
  versions: { n: number; at: string; by: 'ai' | 'you'; turn?: string }[];
};
/** One of the library: how many versions it has, and its chat. */
export type KeptArtifact = Omit<Artifact, 'versions'> & { versions: number; chat: string; from: string };

/** The artifacts of the open chat, for its answers to name and open. */
export const ArtifactsCtx = createContext<{ list: Artifact[]; open(id: string, n?: number): void } | null>(null);
export const useArtifacts = () => useContext(ArtifactsCtx);

export const useKeptArtifacts = () =>
  useQuery({ queryKey: ['chat-artifacts'], queryFn: () => api<KeptArtifact[]>('/api/chats/artifacts') });

/** A folder of the library; its items as `<chat>:<artifact>`. */
export type ArtifactFolder = { id: string; name: string; at: string; items: string[] };
export const useArtifactFolders = () =>
  useQuery({ queryKey: ['chat-artifacts', 'folders'], queryFn: () => api<ArtifactFolder[]>('/api/chats/folders') });

/** A client's or a subject's chats together (D213), and what they share. */
export type ClientLook = { project: string; name: string; accent: string | null; own?: boolean };
export type Space = {
  id: string;
  name: string;
  instructions: string;
  files: { upload: string; name: string; size: number }[];
  notes: ChatNote[];
  look: ClientLook | null;
  chats: number;
};
export const useSpaces = (on = true) =>
  useQuery({ queryKey: ['chat-spaces'], queryFn: () => api<Space[]>('/api/chats/spaces'), enabled: on });

export type ChatNote = { id: string; topic: string; text: string; at: string; by: 'ai' | 'you' };
export type ChatMemory = { paused: boolean; sensitive: boolean; notes: ChatNote[]; instructions?: string };
export const useChatMemory = () =>
  useQuery({ queryKey: ['chat-memory'], queryFn: () => api<ChatMemory>('/api/chats/memory') });
