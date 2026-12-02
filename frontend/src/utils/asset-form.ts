import { createAssetInputSchema, type AssetType, type CreateAssetInput } from "@/services/api/asset-schemas";
import { parseAssetTags } from "./asset-query";
export interface AssetForm { readonly name: string; readonly assetType: AssetType; readonly hostname: string; readonly ipAddress: string; readonly owner: string; readonly department: string; readonly criticality: string; readonly tags: string; readonly metadata: string }
export function parseAssetForm(form: AssetForm): { input?: CreateAssetInput; errors: Partial<Record<keyof AssetForm, string>> } {
  const errors: Partial<Record<keyof AssetForm, string>> = {};
  let metadata: unknown;
  try { metadata = JSON.parse(form.metadata || "{}"); } catch { errors.metadata = "Enter a valid JSON object for metadata."; }
  const result = createAssetInputSchema.safeParse({ name: form.name, assetType: form.assetType, hostname: form.hostname.trim() || null, ipAddress: form.ipAddress.trim() || null, owner: form.owner.trim() || null, department: form.department.trim() || null, criticality: form.criticality.trim() ? Number(form.criticality) : NaN, tags: parseAssetTags(form.tags), metadata });
  const messages: Record<keyof AssetForm, string> = {
    name: form.name.trim() ? "Use at most 255 characters for the asset name." : "Enter an asset name.",
    assetType: "Select a supported asset type.", hostname: "Enter a valid hostname (up to 253 characters).", ipAddress: "Enter a valid IPv4 or IPv6 address.",
    owner: "Use at most 255 characters for the owner.", department: "Use at most 255 characters for the department.",
    criticality: "Enter a criticality between 0 and 1.", tags: "Use up to 50 unique tags, with at most 64 characters each.",
    metadata: "Enter a JSON object up to 32 KiB, with keys up to 100 characters.",
  };
  if (!result.success) for (const issue of result.error.issues) {
    const field = issue.path[0] as keyof AssetForm;
    if (field in messages && !errors[field]) errors[field] = messages[field];
  }
  return result.success && !Object.keys(errors).length ? { input: result.data, errors: {} } : { errors };
}
