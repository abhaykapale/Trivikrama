"use client";

import { useIncidentResource } from "@/hooks/use-incident-resource";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { getCollectorStatus } from "@/services/api/collector";

export function useCollectorStatus(paused = false) {
  const resource = useIncidentResource(true, "collector-status", getCollectorStatus, undefined, paused);
  useVisiblePolling(resource.refreshAutomatic, 15_000, !paused);
  return resource;
}
