import { BellRing, Radio, ShieldAlert, Siren, Timer } from "lucide-react";
import type { DashboardSummary } from "@/types/dashboard";
import { averageEventRate, comparisonText, formatCount, formatMinutes, formatRate } from "@/utils/dashboard-formatters";

export function DashboardKpis({ summary }: { readonly summary: DashboardSummary }) {
  const period = summary.timeRange;
  const priorCritical = summary.incidents.critical - summary.incidents.criticalTrend;
  const resolution = summary.responseTime.avgMinutes;
  const eventRate = averageEventRate(summary.events.totalToday, period) ?? summary.events.eventsPerSecond;
  return (
    <section className="kpi-strip" aria-label="Security operations key metrics">
      <Kpi label="Open incidents" value={formatCount(summary.incidents.open)} exact={`${summary.incidents.open.toLocaleString("en")} currently open incidents created in the last ${period}; ${summary.incidents.investigating.toLocaleString("en")} investigating.`} detail={`${formatCount(summary.incidents.investigating)} investigating; created in last ${period}`} comparison="Current status of this cohort" explanation="This is not the total open backlog. Both periods are filtered by creation time and evaluated using current status, so the API trend is not a historical backlog comparison and is omitted." icon={ShieldAlert} />
      <Kpi label="Critical incidents" value={formatCount(summary.incidents.critical)} exact={`${summary.incidents.critical.toLocaleString("en")} critical incidents created in the last ${period}.`} detail={`Created in last ${period} all statuses`} comparison={priorCritical < 0 ? "Comparison unavailable" : `${summary.incidents.criticalTrend > 0 ? "+" : ""}${summary.incidents.criticalTrend.toLocaleString("en")} incidents vs previous ${period}`} explanation={priorCritical < 0 ? "The reported change is inconsistent with the current count." : `Current: ${summary.incidents.critical.toLocaleString("en")}. Previous: ${priorCritical.toLocaleString("en")}. Compares creation counts in adjacent equal-length windows, not historical critical backlog snapshots.`} icon={Siren} />
      <Kpi label="Events per second" value={formatRate(eventRate)} exact={`${eventRate.toLocaleString("en", { maximumFractionDigits: 20 })} events per second; ${summary.events.totalToday.toLocaleString("en")} events in the last ${period}.`} detail={`${formatCount(summary.events.totalToday)} events in last ${period}`} comparison={comparisonText(summary.events.totalToday, summary.events.epsTrend, period)} explanation={`Average event rate is calculated from the event count divided by the selected window duration, not instantaneous throughput. Compares the last ${period} with the immediately preceding ${period}. Previous counts are not supplied. A reported 100% is ambiguous because the API also uses it for a zero baseline; that comparison is omitted. Lower volume may indicate reduced telemetry.`} icon={Radio} />
      <Kpi label="Alerts" value={formatCount(summary.alerts.totalToday)} exact={`${summary.alerts.totalToday.toLocaleString("en")} alerts; ${summary.alerts.ruleAlerts.toLocaleString("en")} rule alerts; ${summary.alerts.aiAlerts.toLocaleString("en")} AI alerts.`} detail={`${formatCount(summary.alerts.ruleAlerts)} rule + ${formatCount(summary.alerts.aiAlerts)} AI last ${period}`} comparison={comparisonText(summary.alerts.totalToday, summary.alerts.alertsTrend, period)} explanation={`Alert creation count in the last ${period} vs the immediately preceding ${period}. Previous counts are not supplied. A reported 100% cannot distinguish growth from zero from a doubled count, so that comparison is omitted.`} icon={BellRing} />
      <Kpi label="Mean resolution time" value={resolution > 0 ? formatMinutes(resolution) : "Unavailable"} exact={resolution > 0 ? `${resolution.toLocaleString("en", { maximumFractionDigits: 20 })} minutes reported.` : "Resolution time unavailable: no samples, measured zero and rounded zero cannot be distinguished."} detail={summary.responseTime.medianMinutes > 0 ? `${formatMinutes(summary.responseTime.medianMinutes)} median last ${period} cohort` : "Median unavailable or rounded to zero"} comparison={resolution > 0 ? comparisonText(resolution, summary.responseTime.avgTrend, period) : "Comparison unavailable"} explanation={`Measures creation to resolution for resolved incidents created in the last ${period}, compared with those created in the preceding ${period}. The API supplies neither sample counts nor the previous average, maps missing samples to zero, and rounds minutes to one decimal. Zero and ambiguous 100% comparisons are omitted. Median reported: ${summary.responseTime.medianMinutes.toLocaleString("en")} minutes; zero may mean no samples or rounding.`} icon={Timer} />
    </section>
  );
}

function Kpi({ label, value, exact, detail, comparison, explanation, icon: Icon }: {
  readonly label: string; readonly value: string; readonly exact: string;
  readonly detail: string; readonly comparison: string; readonly explanation: string;
  readonly icon: typeof ShieldAlert;
}) {
  return <div className="kpi-cell">
    <div className="kpi-label"><Icon size={15} aria-hidden="true" /><span>{label}</span></div>
    <strong className="kpi-value" title={exact} aria-label={exact}>{value}</strong>
    <div className="kpi-support"><span>{detail}</span><span className="trend neutral">{comparison}</span></div>
    <details className="kpi-details"><summary>Metric details</summary><p>{exact}</p><p>{explanation}</p></details>
  </div>;
}
