/**
 * Where the sun is overhead right now, for Gaia's day and night: the subsolar point, from the Astronomical
 * Almanac's low-precision formulas for the sun (good to about a hundredth of a degree for this century),
 * and Greenwich sidereal time.
 */
const RAD = Math.PI / 180;

/** The latitude and longitude, in degrees (east positive), where the sun is straight overhead at `date`. */
export function subsolarPoint(date: Date): { lat: number; lon: number } {
  // Days since J2000.0 (noon UTC on 1 January 2000).
  const n = date.getTime() / 86_400_000 - 10_957.5;
  const meanLongitude = 280.46 + 0.9856474 * n;
  const anomaly = (357.528 + 0.9856003 * n) * RAD;
  const longitude = (meanLongitude + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * n) * RAD;
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(longitude));
  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(longitude), Math.cos(longitude));
  const siderealTime = (280.46061837 + 360.98564736629 * n) * RAD;
  const lon = ((((rightAscension - siderealTime) / RAD) % 360) + 540) % 360 - 180;
  return { lat: declination / RAD, lon };
}

/**
 * A place on Gaia's model as a unit direction in its own space: north is +y, the Gulf of Guinea
 * (0°, 0°) is −z and 90° east is −x (see scripts/earth-orb.py for the model).
 */
export function earthDirection(lat: number, lon: number): [number, number, number] {
  const c = Math.cos(lat * RAD);
  return [-c * Math.sin(lon * RAD), Math.sin(lat * RAD), -c * Math.cos(lon * RAD)];
}
