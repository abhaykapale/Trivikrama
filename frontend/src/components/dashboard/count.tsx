import { formatCount } from "@/utils/dashboard-formatters";

export function Count({ value }: { readonly value: number }) {
  const exact = value.toLocaleString("en");
  return <span title={exact} aria-label={exact}>{formatCount(value)}</span>;
}
