"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./security.module.css";

const polishTime = (value: string) => new Intl.DateTimeFormat("pl-PL", {
  timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "medium",
}).format(new Date(value));

export default function DayPeriod({ startsAt, resetsAt, generatedAt }: {
  startsAt: string; resetsAt: string; generatedAt: string;
}) {
  const router = useRouter();
  const initialRemaining = Math.max(0, Date.parse(resetsAt) - Date.parse(generatedAt));
  const [remaining, setRemaining] = useState(initialRemaining);

  useEffect(() => {
    // Use the database clock and elapsed time, not the device's timezone/clock.
    const started = performance.now();
    let refreshed = false;
    const tick = () => {
      const next = Math.max(0, initialRemaining - (performance.now() - started));
      setRemaining(next);
      if (next === 0 && !refreshed) { refreshed = true; router.refresh(); }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [generatedAt, initialRemaining, router]);

  const seconds = Math.ceil(remaining / 1000);
  return <div className={styles.period} aria-label="Bieżący dzień rozliczeniowy">
    <p>Dzień liczony od <time dateTime={startsAt}>{polishTime(startsAt)}</time>.
      {" "}Odnowienie: <time dateTime={resetsAt}>{polishTime(resetsAt)}</time>.</p>
    <p>{seconds > 0 ? <strong>Do odnowienia: <span role="timer" aria-live="off">{Math.floor(seconds / 3600)} godz. {Math.floor(seconds % 3600 / 60)} min {seconds % 60} s</span></strong>
      : <>Rozpoczął się nowy dzień. <button type="button" className="history-back" onClick={() => router.refresh()}>Odśwież panel</button></>}</p>
    <p>Wszystkie godziny: czas polski (Europe/Warsaw).</p>
  </div>;
}
