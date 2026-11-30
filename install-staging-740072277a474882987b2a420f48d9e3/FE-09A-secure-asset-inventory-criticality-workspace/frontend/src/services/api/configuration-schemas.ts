import { z } from "zod";

const jsonValue = z.json();
const key = z.string().regex(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/u).max(255);

const configurationItemSchema = z.object({
  key,
  value: jsonValue,
  description: z.string().nullable(),
  isSensitive: z.literal(false),
  updatedAt: z.string().datetime({ offset: true }),
});

export const configurationListSchema = z.object({
  data: z.array(configurationItemSchema).max(100),
});

export const configurationUpdateSchema = z.object({
  key,
  value: jsonValue,
  previousValue: jsonValue,
  updatedAt: z.string().datetime({ offset: true }),
  updatedBy: z.string().uuid(),
});

export type ConfigurationList = z.infer<typeof configurationListSchema>;
export type ConfigurationItem = ConfigurationList["data"][number];
export type ConfigurationUpdate = z.infer<typeof configurationUpdateSchema>;

