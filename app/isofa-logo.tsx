import Image from "next/image";

export default function IsofaLogo({ className = "app-logo" }: { className?: string }) {
  return (
    <a className={className} href="/" aria-label="i-sofa, strona główna">
      <Image src="/isofa/logo.webp" alt="i-sofa" width={461} height={300} unoptimized loading="eager" />
    </a>
  );
}

export function AdvisorBrand({ asHeading = false }: { asHeading?: boolean }) {
  return (
    <div className="brand">
      <IsofaLogo />
      {asHeading ? <h1>Doradca i-sofa</h1> : <p>Twój doradca od mebli tapicerowanych.</p>}
    </div>
  );
}
