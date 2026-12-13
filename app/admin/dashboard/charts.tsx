"use client";

import { Area, Bar, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AdminDay } from "../../../lib/admin-dashboard";
import { metrics, dateLabel, valueLabel } from "./metrics";
import styles from "./dashboard.module.css";

const axis = { fontSize: 13, fill: "var(--muted)" };
const series = "var(--action)";
const compact = new Intl.NumberFormat("pl-PL", { notation: "compact", maximumSignificantDigits: 3 });
const weekday = new Intl.DateTimeFormat("pl-PL", { timeZone: "UTC", weekday: "short" });
const dayName = (date: string) => weekday.format(new Date(date));
const shortDate = (date: string) => dateLabel(date).slice(0, 5);

export default function Charts({ days }: { days: AdminDay[] }) {
  const month = days.length === 30;
  const gaps = days.filter(d => d.cost === null).length;
  return <section className={styles.charts} aria-label="Wykresy dzienne">
    {metrics.map(({ key, title }) => {
      const area = key === "cost";
      return <article className={styles.chart} key={key}>
        <div className={styles.chartHeader}>
          <h2>{title}</h2>
          {key === "tokens" && <div className={styles.legend}><span>Wejściowe</span><span>Wyjściowe</span></div>}
        </div>
        <div className={styles.plot}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={days} margin={{ top: 10, right: 12, bottom: 0, left: 0 }} title={title}>
              <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
              <XAxis dataKey="date" interval="preserveStartEnd" minTickGap={month ? 18 : 8}
                tickFormatter={month ? shortDate : dayName} tick={axis} tickLine={false}
                tickMargin={10} axisLine={{ stroke: "var(--line)" }} padding={area ? { left: 12, right: 8 } : undefined} />
              <YAxis allowDecimals={area} tickFormatter={value => compact.format(value)} tick={axis}
                domain={[0, (max: number) => max || 1]} axisLine={false} tickLine={false} width={area ? 64 : 48} />
              <Tooltip filterNull={false} isAnimationActive={false} cursor={{ fill: "var(--wash)", stroke: "var(--line)" }}
                content={({ active, label }) => {
                  const day = active && days.find(d => d.date === label);
                  return day ? <div className={styles.tip}>
                    {dateLabel(day.date)}
                    <strong>{valueLabel(key, day[key])}{area && day.cost !== null && " USD"}</strong>
                    {key === "tokens" && <>
                      <div>Wejściowe · {valueLabel(key, day.inputTokens)}</div>
                      <div>Wyjściowe · {valueLabel(key, day.outputTokens)}</div>
                      {day.unknown > 0 && "Niepełne dane"}
                    </>}
                    {area && day.unpriced !== 0 && <div>Bez wyceny · {valueLabel("unpriced", day.unpriced)}</div>}
                  </div> : null;
                }} />
              {key === "tokens" ? <>
                <Bar dataKey="inputTokens" name="Wejściowe" stackId="tokens" fill={series} maxBarSize={42} isAnimationActive={false} />
                <Bar dataKey="outputTokens" name="Wyjściowe" stackId="tokens" fill="var(--output)" maxBarSize={42}
                  radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </> : area
                ? <Area dataKey={key} name={title} type="linear" stroke={series} strokeWidth={2.5} fill="var(--isofa-blue)"
                    fillOpacity={0.55} dot={{ fill: series, r: month ? 2 : 3 }} activeDot={{ fill: series, r: 5 }} isAnimationActive={false} />
                : <Bar dataKey={key} name={title} fill={series} radius={[5, 5, 0, 0]} maxBarSize={42} isAnimationActive={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {area && gaps > 0 && <p>Brak pełnej wyceny za {gaps} {gaps === 1 ? "dzień" : "dni"}. Szczegóły w tabeli dziennej.</p>}
      </article>;
    })}
  </section>;
}
