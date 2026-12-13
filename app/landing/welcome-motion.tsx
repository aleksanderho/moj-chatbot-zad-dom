"use client";

import { Fragment, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import styles from "./welcome.module.css";

export function QuestionList({ children }: { children: ReactNode }) {
  function moveQuestions(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element) || !event.target.closest("summary")) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Let native details handle keyboard input and layout. Move neighbouring
    // questions from their previous positions without animating height.
    const rows = Array.from(event.currentTarget.querySelectorAll("details"));
    const positions = () => rows.map(row => row.getBoundingClientRect().top + window.scrollY);
    const before = positions();
    requestAnimationFrame(() => {
      const after = positions();
      rows.forEach((row, i) => {
        const distance = before[i] - after[i];
        if (Math.abs(distance) < 1) return;
        row.animate([{ translate: `0 ${distance}px` }, { translate: "0 0" }], {
          duration: 340, easing: "cubic-bezier(.22, 1, .36, 1)",
        });
      });
    });
  }
  return <div className={styles.topics} onClick={moveQuestions}>{children}</div>;
}

export default function WelcomeMotion({ children }: { children: ReactNode }) {
  const [replay, setReplay] = useState(0);
  const example = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = document.querySelector("[data-welcome]");
    if (!root || !("IntersectionObserver" in window)) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const blocks = root.querySelectorAll("[data-reveal]");
    const conversation = example.current;
    const firstMessage = .35;
    const observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting, intersectionRatio, boundingClientRect } of entries) {
        if (target === conversation) {
          if (intersectionRatio >= firstMessage) {
            conversation.removeAttribute("data-waiting");
            observer.unobserve(conversation);
          }
          continue;
        }
        if (isIntersecting) {
          target.setAttribute("data-entered", "");
        } else if (boundingClientRect.top > 0) {
          // Re-arm below the viewport, never while the reader is moving back up through the block.
          target.removeAttribute("data-entered");
        }
      }
    }, { threshold: [0, firstMessage] });
    function syncMotion() {
      observer.disconnect();
      if (conversation) {
        // On small screens the example follows the photo. Start typing when it comes into view.
        const { top, height } = conversation.getBoundingClientRect();
        const wait = !reduce.matches && top + height * firstMessage > window.innerHeight;
        conversation.toggleAttribute("data-waiting", wait);
        if (wait) observer.observe(conversation);
      }
      for (const block of blocks) {
        block.removeAttribute("data-entered");
        if (!reduce.matches) observer.observe(block);
      }
    }
    syncMotion();
    reduce.addEventListener("change", syncMotion);
    return () => {
      observer.disconnect();
      reduce.removeEventListener("change", syncMotion);
    };
  }, []);

  return (
    <figure ref={example} className={styles.example} aria-label="Rozmowa o kompaktowej sofie">
      <figcaption>
        <span>Przykład</span>
        <button type="button" aria-label="Odtwórz przykład ponownie" onClick={() => setReplay(n => n + 1)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 10a8 8 0 1 1 1 6M4 4v6h6" />
          </svg>
        </button>
      </figcaption>
      <Fragment key={replay}>{children}</Fragment>
    </figure>
  );
}
