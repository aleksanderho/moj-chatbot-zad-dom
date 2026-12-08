import Image from "next/image";
import { WELCOME_ANSWER, WELCOME_QUESTION } from "../../lib/welcome-example";
import WelcomeMotion from "./welcome-motion";
import styles from "./welcome.module.css";

const signup = "/login?mode=signup&next=%2F%3Fnew%3D1";
const login = "/login?next=%2F%3Fnew%3D1";
const shop = "https://i-sofa.pl";
const categories = [
  { name: "Sofy i kanapy", path: "/collections/sofy-i-kanapy", image: "sofa-bella.webp", alt: "Tapicerowana sofa BELLA w pudrowym odcieniu", description: "Do salonu i do spania" },
  { name: "Narożniki", path: "/collections/narozniki", image: "corner-dolly.webp", alt: "Beżowy narożnik DOLLY z szezlongiem", description: "Miejsce na wspólny odpoczynek" },
  { name: "Fotele", path: "/collections/fotele", image: "armchair-ema.webp", alt: "Tapicerowany fotel EMA w jasnym kolorze", description: "Twój kąt z książką" },
];

function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d={diagonal ? "M6 18 18 6M6 6h12v12" : "M4 12h15m-6-6 6 6-6 6"} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
function Brand() {
  return <a className={styles.brand} href="/" aria-label="i-sofa — strona główna"><Image src="/isofa/logo.webp" width={154} height={100} alt="i-sofa" unoptimized /><span>Doradca meblowy</span></a>;
}
function StartLink() {
  return <a className={styles.cta} href={signup}>Porozmawiaj z doradcą <Arrow /></a>;
}

export default function WelcomePage() {
  return <div className={styles.page} data-welcome>
    <WelcomeMotion />
    <a className={styles.skip} href="#tresc">Przejdź do treści</a>
    <header className={styles.header}>
      <div className={`${styles.wrap} ${styles.headerInner}`}>
        <Brand />
        <nav className={styles.nav} aria-label="Nawigacja główna"><a href="#meble">Meble</a><a href="#doradca">Doradca i-sofa</a><a href="#tkaniny">Tkaniny</a></nav>
        <a className={styles.login} href={login}>Zaloguj się <Arrow diagonal /></a>
      </div>
    </header>
    <main id="tresc" className={styles.main} tabIndex={-1}>
      <section className={styles.hero} aria-labelledby="hero-title" data-enter>
        <div className={`${styles.wrap} ${styles.heroInner}`}>
          <div className={styles.heroHead}>
            <div className={styles.heroTitle}><p className={styles.eyebrow}>i-sofa · meble tapicerowane</p><h1 id="hero-title">Meble do Twojego odpoczynku.</h1></div>
            <div className={styles.heroCopy}>
              <p>Sofa, narożnik czy fotel? Doradca i-sofa pomoże Ci określić, czego potrzebujesz — od wymiarów po wybór tkaniny.</p>
              <StartLink /><span className={styles.note}>Rozmowa po zalogowaniu lub założeniu konta.</span>
            </div>
          </div>
          <div className={styles.heroPhoto}><picture><source media="(max-width: 1023px)" srcSet="/isofa/sofa-dolly-room.webp" /><Image src="/isofa/hero-living-room.webp" alt="Jasny tapicerowany mebel i-sofa w salonie" fill sizes="90vw" loading="eager" fetchPriority="high" /></picture></div>
        </div>
      </section>
      <section id="meble" className={styles.collection} aria-labelledby="collection-title">
        <div className={styles.wrap}>
          <div className={styles.sectionHead}><h2 id="collection-title">Miejsce na Twój<br />ulubiony mebel.</h2><a className={styles.textLink} href={shop}>Zobacz sklep i-sofa <Arrow diagonal /></a></div>
          <div className={styles.categories}>
            {categories.map(category => <a className={styles.category} href={`${shop}${category.path}`} key={category.path} aria-label={category.name}>
              <div className={styles.categoryHead}><h3>{category.name}</h3><Arrow diagonal /></div><p>{category.description}</p>
              <div className={styles.categoryPhoto}><Image src={`/isofa/${category.image}`} alt={category.alt} width={1000} height={1000} sizes="(max-width: 639px) 90vw, 30vw" /></div>
            </a>)}
          </div>
        </div>
      </section>
      <section id="doradca" className={styles.advisor} aria-labelledby="advisor-title">
        <div className={`${styles.wrap} ${styles.advisorGrid}`}>
          <div className={styles.advisorCopy}>
            <p className={styles.eyebrow}>Twój doradca i-sofa</p><h2 id="advisor-title">Dobry wybór zaczyna się od rozmowy.</h2>
            <p className={styles.lead}>Opowiedz, jak urządzony jest Twój salon i jak chcesz korzystać z mebla. Razem uporządkujemy najważniejsze kryteria.</p>
            <ul className={styles.criteria}>
              <li><span>Przestrzeń</span><p>Wymiary pokoju i miejsce po rozłożeniu.</p></li>
              <li><span>Codzienność</span><p>Wypoczynek, goście czy codzienne spanie.</p></li>
              <li><span>Tkanina</span><p>Kolor, faktura i sposób pielęgnacji.</p></li>
            </ul><StartLink />
          </div>
          <div className={styles.demo} aria-label="Przykładowa rozmowa z doradcą i-sofa">
            <div className={styles.demoTop}><span className={styles.agentMark} aria-hidden="true">i.</span><div><strong>Doradca i-sofa</strong><span>Pomoc w wyborze mebli</span></div></div>
            <div className={styles.demoMessages}>
              <div className={styles.question}><span>Ty</span><p>{WELCOME_QUESTION}</p></div>
              <div className={styles.answer}><span>Doradca i-sofa</span><p>{WELCOME_ANSWER}</p></div>
            </div><div className={styles.demoBottom}><span>Tak może zacząć się Twoja rozmowa.</span><Arrow /></div>
          </div>
        </div>
      </section>
    </main>
    <footer id="tkaniny" className={styles.closing} aria-labelledby="fabric-title">
      <div className={`${styles.wrap} ${styles.closingInner}`}>
        <div className={styles.fabricGrid}>
          <div className={styles.fabricCopy}>
            <h2 id="fabric-title">Tkaninę najlepiej<br />poznać z bliska.</h2><p>Sprawdź, jak kolor wygląda w świetle Twojego salonu. Dotknij faktury i porównaj ją z meblami, które już masz.</p>
            <a className={styles.textLink} href={`${shop}/collections/probki-tkanin`}>Zobacz próbki tkanin <Arrow diagonal /></a>
            <div className={styles.fabricSamples}><Image src="/isofa/fabric-samples.webp" width={158} height={200} alt="Próbki tkanin tapicerskich rozłożone na sofie obok psa" /></div>
          </div>
          <div className={styles.roomPhoto} data-moment="picture-develops"><Image src="/isofa/corner-cloud-room.webp" width={1800} height={1800} sizes="(max-width: 639px) 90vw, 50vw" alt="Narożnik CLOUD w beżowej tkaninie, w jasnym salonie z łukowym oknem" /></div>
        </div>
        <div className={styles.footerBottom}><Brand /><div className={styles.footerLinks}><a href={shop}>Sklep i-sofa <Arrow diagonal /></a><a href={login}>Zaloguj się <Arrow /></a></div><p>Zdjęcia i logo: <a href={shop}>i-sofa.pl</a></p></div>
      </div>
    </footer>
  </div>;
}
