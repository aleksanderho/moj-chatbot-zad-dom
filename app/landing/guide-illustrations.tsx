import styles from "./welcome.module.css";

function Account() {
  return (
    <>
      <path fill="var(--isofa-sand)" d="M41 65 101 19Q110 12 119 19L179 65V125H41Z" />
      <g className={styles.paper}>
        <rect x="57" y="26" width="106" height="93" rx="8" fill="var(--white)" />
        <circle cx="87" cy="58" r="18" fill="var(--isofa-blue)" stroke="none" />
        <circle cx="87" cy="54" r="5" />
        <path d="M77 67a11 11 0 0 1 20 0M115 53h32m-32 10h21" />
      </g>
      <path fill="var(--wash)" d="M41 65 110 105 179 65V126Q179 134 171 134H49Q41 134 41 126Z" />
      <path fill="var(--isofa-sand)" d="M43 131 103 94Q110 90 117 94L177 131Q175 134 171 134H49Q45 134 43 131Z" />
      <g className={styles.accent}>
        <circle cx="172" cy="106" r="20" fill="currentColor" />
        <path d="m163 106 6 6 12-13" stroke="var(--white)" strokeWidth="3" />
      </g>
    </>
  );
}

function ExampleCard() {
  return (
    <>
      <rect x="34" y="16" width="152" height="114" rx="13" fill="var(--white)" />
      <path d="M34 38h152" />
      <path d="M46 27h.1m7.9 0h.1m7.9 0h.1" strokeWidth="3.5" />
      <g className={styles.paper}>
        <path d="M70 81V66q0-12 12-12h56q12 0 12 12v15" fill="var(--isofa-sand)" />
        <path d="M110 54v29M72 96l-2 6m78-6 2 6" />
        <path d="M76 84v-6a8 8 0 0 0-16 0v11q0 7 7 7h86q7 0 7-7V78a8 8 0 0 0-16 0v6Z" fill="var(--isofa-sand)" />
        <path d="M76 84h68M60 114h28m44 0h28m-23-4-5 4 5 4m-54-8 5 4-5 4" />
        <text x="110" y="118" textAnchor="middle" fill="currentColor" stroke="none" fontSize="11" fontWeight="750">125 cm</text>
      </g>
      <g className={styles.accent}>
        <path d="M165 92 175 136 183 122 196 139 204 132 190 116 206 112Z" fill="currentColor" stroke="var(--white)" />
        <path d="m171 84 4-9m4 15 9-4m-27-3-3-9" />
      </g>
    </>
  );
}

function Messages() {
  return (
    <>
      <g className={styles.paper}>
        <path fill="var(--white)" d="M53 22h90q18 0 18 18v30q0 18-18 18H76l-23 16V88q-18 0-18-18V40q0-18 18-18Z" />
        <path d="M58 50h78M58 63h44" />
      </g>
      <g className={styles.accent}>
        <path fill="var(--isofa-sand)" d="M108 72h60a17 17 0 0 1 17 17v18a17 17 0 0 1-17 17v14l-21-14h-39a17 17 0 0 1-17-17V89a17 17 0 0 1 17-17Z" />
        {[122, 138, 154].map(x => <circle key={x} cx={x} cy="98" r="3" fill="currentColor" />)}
      </g>
    </>
  );
}

const illustrations = [Account, ExampleCard, Messages];

export function GuideIllustration({ index }: { index: number }) {
  const Drawing = illustrations[index];
  return (
    <div className={styles.sketch} aria-hidden="true">
      <svg viewBox="0 0 220 150" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        <Drawing />
      </svg>
      {index < illustrations.length - 1 && (
        <div className={styles.stitches}>
          <svg viewBox="0 0 200 70" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M4 35C58 -14 153 -1 137 26C123 48 93 -11 195 35" strokeDasharray="3 6" />
            <path d="m188 22 8 13-15 3" />
          </svg>
          <svg viewBox="0 0 34 58" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M17 2Q3 14 17 28T17 55" strokeDasharray="2 5" />
            <path d="m16 45 1 10 10-2" />
          </svg>
        </div>
      )}
    </div>
  );
}

const icons = [
  "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM2 9h20M6 6.5h.1m2.9 0h.1",
  "M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14M5 9q2-.5 4 .3M15 9.3q2-.8 4-.3",
  "M7 16h-4V5q0-2 2-2h10q2 0 2 2v2M10 8h10q2 0 2 2v7q0 2-2 2h-1v3l-5-3h-4q-2 0-2-2v-7q0-2 2-2ZM12 13h6",
  "M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18Zm0 4v5l4 2",
];

export function TopicIcon({ index }: { index: number }) {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={icons[index]} />
    </svg>
  );
}

// The question selects the symbol in the speech bubble, even without JavaScript.
export function QuestionScene() {
  return (
    <div className={styles.scene} aria-hidden="true">
      <svg viewBox="0 0 360 202" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        <path fill="var(--isofa-sand)" stroke="none" d="M66 189v-90a92 92 0 0 1 184 0v90" />
        <path d="M18 189h324" />
        <g className={styles.lamp}>
          <path d="M60 6v43" />
          <circle cx="60" cy="73" r="10" fill="var(--white)" />
          <path d="M30 73q7-28 30-28t30 28Z" fill="currentColor" />
        </g>
        <g className={styles.seat}>
          <path d="m104 162-4 27m112-27 4 27" strokeWidth="5" />
          <rect x="83" y="58" width="150" height="110" rx="40" fill="var(--isofa-blue)" />
          <path d="M98 116V99q0-26 24-26h72q24 0 24 26v17M158 76v53" />
          <path d="M122 126q-10-10-15-34 25 6 46-5 5 26 15 36Z" fill="var(--white)" />
          <path d="M114 98l4 4m30-8-2 5M114 141v-19a18 18 0 0 0-36 0v27q0 21 21 21h118q21 0 21-21v-27a18 18 0 0 0-36 0v19Z" fill="var(--isofa-blue)" />
          <rect x="106" y="126" width="104" height="28" rx="12" fill="var(--white)" />
          <path d="M78 129q4 0 7 3m153-3q-4 0-7 3" />
        </g>
        <path d="M250 145h78m-39 1v42m-23 0h46" strokeWidth="4" />
        <path d="M287 122q3-18 17-28M285 122q0-20-13-25m17 24q6-11 20-10" />
        <path d="M298 104Q295 85 315 86q-2 15-17 18Zm-16 4q-18-1-18-16 15 2 18 16Zm17 6q8-11 20-3-7 8-20 3Z" fill="currentColor" />
        <path d="M275 121h24q-6 4-2 8 8 8 0 15h-20q-8-7 0-15 4-4-2-8Z" fill="var(--isofa-sand)" />
      </svg>
      <div className={styles.symbol}>
        <span>?</span>
        {icons.map((_, i) => <TopicIcon key={i} index={i} />)}
      </div>
    </div>
  );
}
