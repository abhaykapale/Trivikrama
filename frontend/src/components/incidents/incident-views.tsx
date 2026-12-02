"use client";
import { useState } from "react";
import { useStoredPreference } from "@/hooks/use-stored-preference";
import { buildIncidentQueueSearch, parseIncidentQueueQuery } from "@/utils/incident-query";
import { parseIncidentViews } from "@/utils/incident-views";
import type { IncidentQueueQuery } from "@/types/incidents";

export function IncidentViews({ scope, query, navigate }: { readonly scope: string; readonly query: IncidentQueueQuery; readonly navigate: (query: IncidentQueueQuery) => void }) {
  const [raw, write] = useStoredPreference(`trivikrama.incident-views.v1:${scope}`);
  const views = parseIncidentViews(raw);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState("");
  function save() {
    const label = name.trim().slice(0, 64);
    if (!label) return;
    if (views.length >= 20 && !views.some((view) => view.name === label)) { setNotice("Remove a saved view before adding another (maximum 20)."); return; }
    write(JSON.stringify([...views.filter((view) => view.name !== label), { name: label, search: buildIncidentQueueSearch({ ...query, page: 1 }) }]));
    setName(""); setNotice("View saved on this browser.");
  }
  return <details className="saved-views"><summary>Saved views</summary><div><p>Filter and sort preferences saved for your account on this browser.</p><label>View name<input value={name} maxLength={64} onChange={(event) => setName(event.target.value)} /></label><button className="secondary-button" type="button" disabled={!name.trim()} onClick={save}>Save view</button><span role="status">{notice}</span>{views.map((view) => <div className="saved-view-row" key={view.name}><button className="secondary-button" type="button" onClick={() => navigate(parseIncidentQueueQuery(new URLSearchParams(view.search)))}>{view.name}</button><button className="icon-button" type="button" aria-label={`Delete view ${view.name}`} onClick={() => write(JSON.stringify(views.filter((item) => item.name !== view.name)))}>×</button></div>)}</div></details>;
}
