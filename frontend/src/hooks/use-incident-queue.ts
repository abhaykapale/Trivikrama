"use client";

import { useIncidentResource } from "@/hooks/use-incident-resource";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { getIncidentQueue } from "@/services/api/incidents";
import type { IncidentQueueQuery } from "@/types/incidents";
import { buildIncidentQueueSearch } from "@/utils/incident-query";

export function useIncidentQueue(query: IncidentQueueQuery) {
  const resource = useIncidentResource(true, `incident-queue:${buildIncidentQueueSearch(query)}`, (signal) => getIncidentQueue(query, signal));
  useVisiblePolling(resource.refresh, 30_000);
  return resource;
}
