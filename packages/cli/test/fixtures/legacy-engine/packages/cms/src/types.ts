/* The content model's types and helpers, in the engine's shape. */
export type ImageValue = { src: string; alt?: string };

type Base = { name: string; label: string; help?: string; half?: boolean };

export type Field =
  | (Base & { type: 'text' | 'textarea' | 'richtext' | 'url' | 'date' | 'boolean' })
  | (Base & { type: 'image' })
  | (Base & { type: 'select'; options: { value: string; label: string }[] })
  | (Base & { type: 'list'; fields: Field[] })
  | (Base & { type: 'reference'; collection: string; multiple?: boolean });

export type Section = { key: string; label: string; fields: Field[] };
export type PageDef = { slug: string; label: string; route: string; group: string; sections: Section[]; defaults: Record<string, any> };
export type CollectionDef = {
  name: string;
  label: string;
  singular: string;
  titleField: string;
  route?: string;
  fields: Field[];
  defaults: Record<string, any>[];
};
export type SettingsDef = { key: string; label: string; fields: Field[]; defaults: Record<string, any> };

export const f = {
  text: (name: string, label: string): Field => ({ type: 'text', name, label }),
  rich: (name: string, label: string): Field => ({ type: 'richtext', name, label }),
  image: (name: string, label: string): Field => ({ type: 'image', name, label }),
  ref: (name: string, label: string, collection: string): Field => ({ type: 'reference', name, label, collection }),
};
