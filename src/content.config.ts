import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Plait's user docs, copied from the plait repository by scripts/sync-docs.mjs.
const docs = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/docs' }),
  schema: z.object({
    title: z.string(),
    label: z.string(),
    order: z.number(),
    group: z.string().optional(),
    source: z.string(),
    commit: z.string(),
  }),
});

export const collections = { docs };
