import { z } from "zod";
const text = (size: number) => z.string().trim().min(1).max(size);
const introduction = z.object({
  paragraphs: z.array(text(600)).min(1).max(4),
  steps: z.array(z.tuple([text(90), text(500)])).min(1).max(6),
}).strict();
// Private releases identify an immutable file set. No visitor-supplied storage paths.
export const guideSchema = z.object({
  recipient: text(80),
  title: text(120),
  titleAr: text(120),
  revision: z.number().int().positive(),
  description: text(450),
  descriptionAr: text(450),
  priceUsd: z.number().int().positive().max(1000000),
  channel: z.enum(["fiverr", "direct"]),
  release: z.object({item:z.string().uuid(),digest:z.string().regex(/^[a-f0-9]{64}$/)}).strict().optional(),
  welcome: z.object({ en: introduction, ar: introduction }).strict().optional(),
  groups: z.array(z.object({
    label: text(80), labelAr: text(80), files: z.array(text(125)).min(1).max(25),
  }).strict()).min(1).max(12),
  renders: z.array(z.string().max(600000).regex(/^\/9j\/[A-Za-z0-9+/]*={0,2}$/)).min(1).max(2),
}).strict();
export type Guide = z.infer<typeof guideSchema>;
