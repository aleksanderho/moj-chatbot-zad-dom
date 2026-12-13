"use client";

import Image from "next/image";
import { useRef } from "react";
import styles from "./welcome.module.css";

const rooms = [
  {
    id: "sofa", title: "Sofa do kawalerki", hint: "Jaką sofę wybrać, by nie zasłonić wyjścia na balkon?",
    alt: "Jasnoszara sofa z pikowanym siedziskiem przy oknie", width: 1500, height: 1000,
  },
  {
    id: "corner", title: "Narożnik dla gości", hint: "Który narożnik ma funkcję spania i pojemnik na pościel?",
    alt: "Szary narożnik z szezlongiem i rdzawymi poduszkami", width: 1440, height: 1800,
  },
  {
    id: "chairs", title: "Krzesła do jadalni", hint: "Z jakiego obicia łatwo usunąć plamy?",
    alt: "Dwa kremowe krzesła na drewnianych nogach przy stole", width: 1000, height: 1000,
  },
];

export default function AdviceGallery() {
  const choices = useRef<HTMLFieldSetElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  // The radios drive the CSS, including with JS disabled. Arrows and swipes
  // select the same radios without stealing keyboard focus or scrolling.
  function move(delta: number) {
    const inputs = choices.current?.querySelectorAll("input");
    if (!inputs?.length) return;
    const current = Array.from(inputs).findIndex(input => input.checked);
    inputs[(current + delta + inputs.length) % inputs.length].click();
  }

  return (
    <div className={`${styles.wrap} ${styles.gallery}`} data-reveal>
      <h2 id="situations-title"><span>Kiedy przyda się porada?</span></h2>
      <figure data-reveal>
        <div
          className={styles.photos}
          onTouchStart={({ touches }) => {
            start.current = touches.length === 1 ? { x: touches[0].clientX, y: touches[0].clientY } : null;
          }}
          onTouchCancel={() => { start.current = null; }}
          onTouchEnd={({ changedTouches }) => {
            if (!start.current) return;
            const dx = changedTouches[0].clientX - start.current.x;
            const dy = changedTouches[0].clientY - start.current.y;
            start.current = null;
            if (Math.abs(dx) > Math.max(42, Math.abs(dy) * 1.5)) move(dx < 0 ? 1 : -1);
          }}
        >
          {rooms.map(room => (
            <Image key={room.id} data-room={room.id} alt={room.alt} src={`/isofa/advice-${room.id}.webp`}
              width={room.width} height={room.height} unoptimized draggable={false} />
          ))}
        </div>
        <figcaption className={styles.controls}>
          <div className={styles.counter} aria-live="polite" aria-atomic="true">
            {rooms.map((room, i) => (
              <span key={room.id} data-room={room.id}>0{i + 1}<span className={styles.srOnly}>. {room.title}</span></span>
            ))}
            <i aria-hidden="true" /> 03
          </div>
          {[-1, 1].map(delta => (
            <button type="button" key={delta} aria-label={delta < 0 ? "Poprzednie zdjęcie" : "Następne zdjęcie"} onClick={() => move(delta)}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={delta < 0 ? "M21 12H3m7-7-7 7 7 7" : "M3 12h18m-7-7 7 7-7 7"} />
              </svg>
            </button>
          ))}
        </figcaption>
      </figure>
      <fieldset ref={choices} className={styles.choices} aria-label="Wybierz aranżację">
        {rooms.map((room, i) => (
          <label key={room.id} data-reveal>
            <input type="radio" name="room" value={room.id} defaultChecked={i === 0} aria-label={room.title} aria-describedby={`hint-${room.id}`} />
            <Image src={`/isofa/advice-${room.id}.webp`} width={80} height={80} alt="" unoptimized />
            <span>
              <strong>{room.title}</strong>
              <span id={`hint-${room.id}`}>{room.hint}</span>
            </span>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="m7.5 12 3 3 6-6" />
            </svg>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
