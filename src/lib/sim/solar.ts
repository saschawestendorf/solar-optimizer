const RAD = Math.PI / 180;

export interface SunPosition {
  /** Kosinus des Zenitwinkels (kleiner oder gleich 0: Sonne unter dem Horizont). */
  cosZenith: number;
  /** Komponenten des Sonnenvektors: nach oben, nach Süden, nach Westen. */
  up: number;
  south: number;
  west: number;
  /** Extraterrestrische Strahlung auf die Horizontale in W/m². */
  extraHorizontal: number;
}

/**
 * Sonnenstand für einen Zeitpunkt in UTC.
 * @param dayOfYear Tag im Jahr ab 1, mit Nachkommaanteil
 * @param utcHour Stunde in UTC mit Nachkommaanteil
 */
export function sunPosition(lat: number, lon: number, dayOfYear: number, utcHour: number): SunPosition {
  const b = ((360 * (dayOfYear - 81)) / 364) * RAD;
  const equationOfTime = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const declination = 23.45 * RAD * Math.sin(((360 * (284 + dayOfYear)) / 365) * RAD);
  const solarTime = utcHour + lon / 15 + equationOfTime / 60;
  const hourAngle = 15 * (solarTime - 12) * RAD;
  const phi = lat * RAD;

  const up = Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle);
  const south = Math.cos(declination) * Math.cos(hourAngle) * Math.sin(phi) - Math.sin(declination) * Math.cos(phi);
  const west = Math.cos(declination) * Math.sin(hourAngle);
  const extra = 1367 * (1 + 0.033 * Math.cos(((360 * dayOfYear) / 365) * RAD));
  return { cosZenith: up, up, south, west, extraHorizontal: Math.max(0, extra * up) };
}

/** Diffusanteil nach Erbs aus dem Klarheitsindex, falls keine Messwerte vorliegen. */
export function erbsDiffuseFraction(kt: number): number {
  if (kt <= 0.22) return 1 - 0.09 * kt;
  if (kt <= 0.8) return 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4;
  return 0.165;
}

/**
 * Einstrahlung auf eine geneigte Fläche in W/m² (isotropes Himmelsmodell).
 * @param azimuth Kompasswinkel der Fläche (180 = Süd)
 */
export function planeOfArray(
  sun: SunPosition,
  ghi: number,
  dhi: number | null,
  tilt: number,
  azimuth: number,
  albedo: number,
): number {
  if (ghi <= 0 || sun.cosZenith <= 0) return 0;
  let diffuse = dhi;
  if (diffuse === null || diffuse < 0) {
    const kt = sun.extraHorizontal > 0 ? Math.min(1, ghi / sun.extraHorizontal) : 0;
    diffuse = ghi * erbsDiffuseFraction(kt);
  }
  diffuse = Math.min(diffuse, ghi);
  const beta = tilt * RAD;
  const gamma = (azimuth - 180) * RAD;
  const cosIncidence =
    sun.up * Math.cos(beta) + sun.south * Math.sin(beta) * Math.cos(gamma) + sun.west * Math.sin(beta) * Math.sin(gamma);
  // Bei sehr flachem Sonnenstand begrenzen, damit der Direktanteil nicht überhöht wird.
  const beamRatio = Math.max(0, cosIncidence) / Math.max(sun.cosZenith, 0.087);
  const beam = (ghi - diffuse) * beamRatio;
  const sky = (diffuse * (1 + Math.cos(beta))) / 2;
  const ground = (ghi * albedo * (1 - Math.cos(beta))) / 2;
  return beam + sky + ground;
}
