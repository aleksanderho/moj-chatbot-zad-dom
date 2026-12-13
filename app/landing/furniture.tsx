import Image from "next/image";
import styles from "./welcome.module.css";

const photo = "/isofa/maya-chair.webp";

// MAYA 15 is the original photo. The midtones are measured on both sides
// of the fold in each of the other four supplied swatches.
const fabrics = [
  { code: "15", color: "różowy", rgb: null },
  { code: "21", color: "szary", rgb: [109, 108, 107] },
  { code: "06", color: "musztardowy", rgb: [147, 85, 34] },
  { code: "07", color: "zielony", rgb: [62, 68, 32] },
  { code: "09", color: "granatowy", rgb: [38, 44, 58] },
] as const;

// Work in the original 2364 × 2364 coordinate system. The second contour
// cuts the two loose cushions out of the backrest.
const backAndBase = `
  M307 954 C301 902 298 856 325 830 Q346 796 391 797
  C585 800 912 821 1142 831 C1189 834 1199 841 1211 875
  L1240 965 Q1220 970 1200 982 L1192 985 1182 980 1174 984 1174 990
  Q1158 987 1164 1006 C1146 1027 1145 1048 1140 1091
  Q1133 1101 1130 1134 C1125 1146 1112 1162 1124 1186
  Q1126 1192 1139 1219 Q1097 1230 1095 1270
  Q1094 1318 1085 1335 L1087 1356 Q1088 1362 1100 1359
  C1116 1420 1145 1524 1170 1552 Q1157 1571 1174 1613
  L731 1656 728 1694 Q725 1714 697 1715
  L274 1627 Q259 1625 257 1588 L246 1223 290 1223
  Q304 1218 287 1202 L244 1202 244 1169 271 1146
  Q273 1180 286 1177 Q306 1177 303 1136 L326 1131
  Q341 1122 344 1080 Q345 1062 327 1047
  Q334 1038 329 1029 Q335 1015 323 1002
  Q299 997 296 1030 L285 1045 278 1045 279 970
  Q279 950 307 954 Z
  M430 858 Q426 834 462 852 Q481 847 562 855
  Q598 858 620 837 Q629 813 642 831 L670 851 714 895
  Q711 867 732 880 L764 888 795 901 877 931 936 951
  C973 982 984 1052 994 1150 L752 1153
  Q666 1156 623 1168 Q571 1115 525 1053
  C484 990 448 938 430 858 Z`;

// The seat is visible on the other side of the reader, above the book
// and toy, with a small triangle below the pages.
const seat = `
  M1386 1144 C1494 1141 1681 1133 1696 1193
  L1696 1203 Q1709 1224 1705 1322
  Q1624 1326 1565 1341 L1562 1335
  Q1604 1319 1602 1302 C1600 1277 1560 1280 1533 1309
  L1528 1306 Q1523 1278 1492 1279
  C1485 1253 1447 1252 1424 1274 Q1417 1252 1370 1232
  L1352 1220 1350 1199 Q1368 1167 1371 1147 Z
  M1674 1426 L1705 1395 1706 1456 Z`;

// Map luminance to fabric colour while retaining the weave and the window reflections.
function tones(channel: number) {
  return [0, .18 * channel, .38 * channel, .58 * channel, .8 * channel, channel,
    1.2 * channel + 7, 1.36 * channel + 26, .8 * channel + 135]
    .map(value => (value / 255).toFixed(4)).join(" ");
}

function FabricLayer() {
  return (
    <svg viewBox="0 0 2364 2364" aria-hidden="true">
      <defs>
        <image id="maya-original" href={photo} width="2364" height="2364" />
        <path id="maya-outline" d={backAndBase + seat} fillRule="evenodd" clipRule="evenodd" />
        <clipPath id="maya-limit">
          <use href="#maya-outline" clipRule="evenodd" />
        </clipPath>
        <filter id="maya-edge">
          <feGaussianBlur stdDeviation="1.7" />
        </filter>
        {/* Soften the inside edge without spilling the tint outside the traced fabric. */}
        <mask id="maya-upholstery" maskUnits="userSpaceOnUse" x="226" y="785" width="1490" height="940">
          <use href="#maya-outline" fill="white" filter="url(#maya-edge)" />
        </mask>
        {fabrics.map(({ code, rgb }) => rgb && (
          <filter key={code} id={`maya-${code}`} colorInterpolationFilters="sRGB">
            <feColorMatrix type="saturate" values="0" />
            <feComponentTransfer>
              <feFuncR type="table" tableValues={tones(rgb[0])} />
              <feFuncG type="table" tableValues={tones(rgb[1])} />
              <feFuncB type="table" tableValues={tones(rgb[2])} />
            </feComponentTransfer>
          </filter>
        ))}
      </defs>
      <g clipPath="url(#maya-limit)" mask="url(#maya-upholstery)">
        {fabrics.map(({ code, rgb }) => rgb && (
          <use key={code} data-code={code} href="#maya-original" filter={`url(#maya-${code})`} />
        ))}
      </g>
    </svg>
  );
}

export function Upholstery() {
  return (
    <fieldset className={styles.upholstery}>
      <legend className="sr-only">Wybierz kolor tkaniny fotela</legend>
      <div className={styles.chairPhoto}>
        <Image src={photo} width={1536} height={1536} alt="Fotel w wybranej tkaninie MAYA obok dziewczynki z książką i psa" unoptimized />
        <FabricLayer />
      </div>
      <div className={styles.samples}>
        {fabrics.map(({ code, color }) => (
          <label key={code} title={`MAYA ${code}, ${color}`}>
            <input
              type="radio"
              name="kolor"
              value={code}
              defaultChecked={code === "15"}
              aria-label={`MAYA ${code}, ${color}`}
              style={{ backgroundImage: `url(/isofa/maya-${code}.webp)` }}
            />
            <span>{code}</span>
          </label>
        ))}
      </div>
      <output aria-live="polite">
        {fabrics.map(({ code, color }) => (
          <span key={code} data-code={code}><strong>MAYA {code}</strong> · {color}</span>
        ))}
      </output>
    </fieldset>
  );
}
