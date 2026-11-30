import { z } from "zod";

export const ASSET_TYPES = ["server", "workstation", "network_device", "application"] as const;
export const assetTypeSchema = z.enum(ASSET_TYPES);
const dateTime = z.string().datetime({ offset: true });
const nullableText = (maximum: number) => z.string().trim().min(1).max(maximum).nullable();
const hostname = z.string().trim().min(1).max(253).regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/iu).nullable();
const ipAddress = z.union([z.ipv4(), z.ipv6()]).nullable();
const tags = z.array(z.string().trim().min(1).max(64)).max(50).refine(
  (values) => new Set(values.map((value) => value.toLowerCase())).size === values.length,
  "Tags must be unique regardless of letter case.",
);
const metadata = z.record(z.string().max(100), z.unknown()).refine(
  (value) => new TextEncoder().encode(JSON.stringify(value)).length <= 32_768,
  "Metadata must not exceed 32,768 UTF-8 bytes.",
);

export const assetSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(255),
  assetType: assetTypeSchema,
  ipAddress,
  hostname,
  criticality: z.number().finite().min(0).max(1),
  owner: nullableText(255),
  department: nullableText(255),
  tags,
  isActive: z.boolean(),
  createdAt: dateTime,
  updatedAt: dateTime,
});

export const assetDetailSchema = assetSchema.extend({ metadata });
export const assetListSchema = z.object({
  data: z.array(assetSchema).max(100),
  pagination: z.object({
    page: z.number().int().positive(), limit: z.number().int().min(1).max(100), total: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(), hasNext: z.boolean(), hasPrev: z.boolean(),
  }),
});

export const createAssetInputSchema = z.object({
  name: z.string().trim().min(1).max(255),
  assetType: assetTypeSchema,
  ipAddress: ipAddress.optional(),
  hostname: hostname.optional(),
  criticality: z.number().finite().min(0).max(1),
  owner: nullableText(255).optional(),
  department: nullableText(255).optional(),
  tags,
  metadata,
}).strict();

export const updateAssetInputSchema = createAssetInputSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one changed field is required.",
);

export type AssetType = z.infer<typeof assetTypeSchema>;
export type Asset = z.infer<typeof assetSchema>;
export type AssetDetail = z.infer<typeof assetDetailSchema>;
export type AssetList = z.infer<typeof assetListSchema>;
export type CreateAssetInput = z.infer<typeof createAssetInputSchema>;
export type UpdateAssetInput = z.infer<typeof updateAssetInputSchema>;
