import { SECTION_BLOCKS } from '@craeftware/schema';
import type { AdminSchema } from '@/api/schema';

/** A block's definition: also a ready-made one the site no longer offers, still named and edited on its page. */
export const blockDef = (schema: AdminSchema | undefined, type: string) =>
  schema?.builder.blocks.find((b) => b.type === type) ?? SECTION_BLOCKS.find((b) => b.type === type);
