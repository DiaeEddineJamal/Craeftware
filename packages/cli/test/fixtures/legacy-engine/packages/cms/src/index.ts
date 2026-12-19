export * from './types';
export * from './settings';
export * from './custom-pages';

import type { CollectionDef, PageDef } from './types';
import { homePage } from './pages/home';
import * as notesPages from './pages/notes';
import { notes } from './collections/notes';

export const PAGES: PageDef[] = [homePage, ...notesPages.pages];
export const COLLECTIONS: CollectionDef[] = [notes];
