"use client";

import { useIncidentResource } from "@/hooks/use-incident-resource";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { getCollectorStatus } from "@/services/api/collector";

export function useCollectorStatus() {
  const resource = useIncidentResource(true, "collector-status", getCollectorStatus);
  useVisiblePolling(resource.refresh, 15_000);
  return resource;
}
