import type { CSSProperties } from "react";
import Image from "next/image";
import { SOFA_EXAMPLE_PATH, WELCOME_ANSWER, WELCOME_QUESTION } from "../../lib/welcome-example";
import IsofaLogo from "../isofa-logo";
import ThemeToggle from "../theme-toggle";
import AdviceGallery from "./advice-gallery";
import { GuideIllustration, QuestionScene, TopicIcon } from "./guide-illustrations";
import { Upholstery } from "./furniture";
import WelcomeMotion, { QuestionList } from "./welcome-motion";
import styles from "./welcome.module.css";

const signup = "/login?mode=signup&next=%2F%3Fnew%3D1";
const continueSignup = `/login?mode=signup&next=${encodeURIComponent(SOFA_EXAMPLE_PATH)}`;
const login = "/login?next=%2F%3Fnew%3D1";
const steps = [
  { title: "Zacznij od konta", detail: "Podaj e-mail i hasło lub użyj konta Google.", action: "Załóż konto", href: signup },
  { title: "Kliknij przykład", detail: "W czacie czeka pytanie o sofę do 125 cm.", action: "Zapytaj o sofę", href: continueSignup },
  { title: "Zadaj własne pytanie", detail: "Podaj wymiary i opisz, jak lubisz siedzieć.", action: "Zobacz inspiracje", href: "#dla-kogo" },
];
const questions = [
  ["Czy muszę coś instalować?", "Wystarczy przeglądarka. Zaloguj się i zacznij rozmowę."],
  ["Czy doradca zna całą ofertę?", "Doradca korzysta z dokumentów na Twoim koncie. Mogą zawierać tylko część oferty sklepu."],
  ["Co się dzieje z moimi rozmowami?", "Rozmowy zapisują się na Twoim koncie. W zakładce „Historia” możesz do nich wrócić lub je usunąć."],
  ["Czy są limity rozmów?", "Tak. Gdy osiągniesz limit godzinowy lub dzienny, zobaczysz, kiedy możesz wrócić do rozmowy."],
];

function Icon({ name }: { name: "sofa" | "arrow" | "user" | "down" | "external" | "ruler" | "cushion" | "fabric" }) {
  const paths = {
    sofa: "M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3M5 18v2m14-2v2M6 14h12v-2a2 2 0 1 1 4 0v3a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-3a2 2 0 1 1 4 0zM12 5v9",
    arrow: "M3 12h17m-7-7 7 7-7 7",
    down: "M12 3v17m-7-7 7 7 7-7",
    external: "M5 19 19 5M6 5h13v13",
    user: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4.5 20a7.5 6 0 0 1 15 0",
    ruler: "M2 16 16 2l6 6L8 22zM6 12l2 2m1-5 3 3m0-6 2 2",
    cushion: "M3 3q2-1 4 1a19 19 0 0 1 10 0q2-2 4-1 1 2-1 4a19 19 0 0 1 0 10q2 2 1 4-2 1-4-1a19 19 0 0 1-10 0q-2 2-4 1-1-2 1-4a19 19 0 0 1 0-10Q2 5 3 3ZM7 7l1.5 1.5M17 7l-1.5 1.5M7 17l1.5-1.5M17 17l-1.5-1.5",
    fabric: "M3 18V3h7v15a3.5 3.5 0 0 1-7 0ZM10 11l6-6 5 5-11 10M15 16h6v5H7m-1-3h1M3 8h7M3 13h7",
  };
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function StartLink() {
  return <a className={styles.cta} href={signup}>Zacznij za darmo <Icon name="arrow" /></a>;
}

function Threads() {
  return (
    <svg aria-hidden="true" className={styles.threads} viewBox="0 0 1000 200" fill="none" stroke="currentColor">
      {Array.from({ length: 18 }, (_, i) => (
        <path key={i} d={`M0 ${100 + i * 4} C300 ${205 - i * 8}, 330 ${-95 + i * 11}, 605 ${96 + i * 3} S865 ${203 - i * 14}, 1000 50`} />
      ))}
    </svg>
  );
}

// Leave the complete text in the HTML. Only the visual timing changes.
function Line({ text }: { text: string }) {
  return (
    <p role="group" aria-label={text}>
      {Array.from(text.replace(/(\d) cm/g, "$1\u00a0cm")).map((letter, index) => (
        <span key={index} aria-hidden="true" style={{ "--i": index } as CSSProperties}>{letter}</span>
      ))}
    </p>
  );
}

function Example() {
  return (
    <WelcomeMotion>
      <div className={styles.question}>
        <Line text={WELCOME_QUESTION} />
      </div>
      <div className={styles.reply}>
        <span className={styles.avatar}><Icon name="sofa" /></span>
        <div>
          <strong>Doradca i-sofa</strong>
          <Line text={WELCOME_ANSWER} />
          <div className={styles.followUp}>
            <a className={styles.continueLink} href={continueSignup} aria-describedby="continue-info">
              Znajdź sofę dla siebie <Icon name="arrow" />
            </a>
            <small id="continue-info">Po rejestracji wrócisz do tej rozmowy.</small>
          </div>
        </div>
      </div>
    </WelcomeMotion>
  );
}

function SofaPhoto() {
  return (
    <figure className={styles.room}>
      <div className={styles.photo}>
        <Image src="/isofa/sofa-125.webp" alt="Uśmiechnięta dziewczynka odpoczywa na pudroworóżowej sofie" width={1440} height={2160} loading="eager" fetchPriority="high" unoptimized />
      </div>
      <figcaption className={styles.measure}>
        <span aria-hidden="true" />
        <span>125 cm</span>
        <span aria-hidden="true" />
      </figcaption>
    </figure>
  );
}

export default function WelcomePage() {
  return (
    <div className={styles.page} data-welcome>
      <a className={styles.skip} href="#tresc">Przejdź do treści</a>
      <header className={styles.header}>
        <div className={`${styles.wrap} ${styles.headerInner}`}>
          <IsofaLogo className={styles.brand} />
          <nav className={styles.nav} aria-label="Nawigacja główna">
            <a href="#mozliwosci">Pomoc w wyborze</a>
            <a href="#jak-to-dziala">Jak to działa</a>
            <a href="#dla-kogo">Dla kogo</a>
            <a href="#pytania">Pytania</a>
          </nav>
          <div className={styles.actions}>
            <ThemeToggle />
            <a className={styles.login} href={login}><Icon name="user" />Zaloguj się</a>
          </div>
        </div>
      </header>
      <main id="tresc" className={styles.main} tabIndex={-1}>
        <section id="start" className={styles.hero} aria-labelledby="hero-title">
          <div className={`${styles.wrap} ${styles.heroInner}`}>
            <div className={styles.intro}>
              <p className={styles.eyebrow}>Doradca meblowy i-sofa</p>
              <h1 id="hero-title">Znajdź mebel, <span>który pasuje</span> <em>do Ciebie.</em></h1>
              <p className={styles.lead}>Podaj wymiary, a doradca pomoże Ci wybrać sofę, narożnik lub krzesło.</p>
              <StartLink />
            </div>
            <div className={styles.stage}>
              <Example />
              <SofaPhoto />
            </div>
            <a href="#doradca" className={styles.scroll}><Icon name="down" />Poznaj doradcę</a>
          </div>
        </section>

        <section className={styles.result} id="doradca" aria-labelledby="result-title">
          <div className={styles.ruler} aria-hidden="true" />
          <div className={styles.wrap} data-reveal>
            <h2 id="result-title"><span>Mniej modeli do porównania</span></h2>
            <p>Sofy o tej samej szerokości mogą mieć różną głębokość siedziska. Doradca zapyta, jak lubisz siedzieć, i na podstawie dostępnych opisów wskaże <strong>do trzech pasujących modeli</strong>.</p>
          </div>
        </section>

        <section id="mozliwosci" className={styles.features} aria-labelledby="features-title">
          <div className={`${styles.wrap} ${styles.featureGrid}`}>
            <div data-reveal>
              <h2 id="features-title"><span>W czym pomoże doradca?</span></h2>
              <ul className={styles.criteria}>
                <li><Icon name="ruler" /><div><h3>Wymiary</h3><p>Sprawdzisz, czy sofa zmieści się w pokoju także po rozłożeniu.</p></div></li>
                <li><Icon name="cushion" /><div><h3>Wygoda i funkcje</h3><p>Dobierzesz twardość siedziska, wysokość oparcia i funkcję spania.</p></div></li>
                <li><Icon name="fabric" /><div><h3>Tkanina</h3><p>Porównasz kolory i faktury obić oraz łatwość ich czyszczenia.</p></div></li>
              </ul>
              <a className={styles.textLink} href="https://i-sofa.pl/collections/probki-tkanin">Zobacz próbki tkanin <Icon name="external" /></a>
            </div>
            <div data-reveal><Upholstery /></div>
          </div>
        </section>

        <section id="jak-to-dziala" className={styles.steps} aria-labelledby="steps-title">
          <Threads />
          <div className={styles.wrap} data-reveal>
            <h2 id="steps-title"><span>Jak to działa?</span></h2>
            <ol>
              {steps.map(({ title, detail, action, href }, i) => (
                <li key={title} data-reveal>
                  <GuideIllustration index={i} />
                  <div>
                    <h3><span aria-hidden="true">0{i + 1}</span> {title}</h3>
                    <p>{detail}</p>
                    <a className={i === 0 ? styles.cta : styles.textLink} href={href}>
                      {action} <Icon name={i === 2 ? "down" : "arrow"} />
                    </a>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="dla-kogo" aria-labelledby="situations-title">
          <AdviceGallery />
        </section>

        <section id="pytania" className={styles.faq} aria-labelledby="questions-title">
          <div className={`${styles.wrap} ${styles.answers}`} data-reveal>
            <div className={styles.faqIntro}>
              <h2 id="questions-title"><span>Pytania i&nbsp;odpowiedzi</span></h2>
              <QuestionScene />
            </div>
            <QuestionList>
              {questions.map(([question, answer], i) => (
                <details name="isofa-questions" key={question} data-topic={i}>
                  <summary><TopicIcon index={i} />{question}<span aria-hidden="true" /></summary>
                  <p>{answer}</p>
                </details>
              ))}
            </QuestionList>
          </div>
        </section>

        <section id="rozmowa" className={styles.close} aria-labelledby="close-title">
          <Threads />
          <div className={styles.wrap} data-reveal>
            <h2 id="close-title"><span>Opowiedz, jakiego mebla szukasz.</span></h2>
            <StartLink />
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <div className={styles.wrap}>
          <IsofaLogo className={styles.brand} />
          <span>Doradca klientów sklepu i-sofa.pl</span>
          <a className={styles.textLink} href="https://i-sofa.pl">Sklep i-sofa <Icon name="external" /></a>
        </div>
      </footer>
    </div>
  );
}
