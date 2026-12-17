// Offline prayer-time calculation. Used when the AlAdhan API cannot be reached,
// with the same method parameters AlAdhan returned the last time it was online.
// Standard astronomical formulas (sun declination and equation of time).
(function (root) {
  const DEG = Math.PI / 180;
  const dsin = (d) => Math.sin(d * DEG);
  const dcos = (d) => Math.cos(d * DEG);
  const dtan = (d) => Math.tan(d * DEG);
  const darcsin = (x) => Math.asin(x) / DEG;
  const darccos = (x) => Math.acos(x) / DEG;
  const darctan2 = (y, x) => Math.atan2(y, x) / DEG;
  const darccot = (x) => Math.atan(1 / x) / DEG;
  const fix = (a, b) => { const r = a - b * Math.floor(a / b); return r < 0 ? r + b : r; };

  // Singapore (MUIS) parameters, the method the app has always described as its default.
  const DEFAULT_METHOD = { name: 'Majlis Ugama Islam Singapura, Singapore', params: { Fajr: 20, Isha: 18 } };

  function julian(year, month, day) {
    if (month <= 2) { year -= 1; month += 12; }
    const a = Math.floor(year / 100);
    const b = 2 - a + Math.floor(a / 4);
    return Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + day + b - 1524.5;
  }

  function sunPosition(jd) {
    const d = jd - 2451545.0;
    const g = fix(357.529 + 0.98560028 * d, 360);
    const q = fix(280.459 + 0.98564736 * d, 360);
    const l = fix(q + 1.915 * dsin(g) + 0.020 * dsin(2 * g), 360);
    const e = 23.439 - 0.00000036 * d;
    const ra = darctan2(dcos(e) * dsin(l), dcos(l)) / 15;
    return { declination: darcsin(dsin(e) * dsin(l)), equation: q / 15 - fix(ra, 24) };
  }

  // "18" -> { angle: 18 }, "90 min" -> { minutes: 90 }
  function parseParam(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'number') return { angle: value };
    const text = String(value).trim();
    const minutes = text.match(/^(-?\d+(?:\.\d+)?)\s*min/i);
    if (minutes) return { minutes: Number(minutes[1]) };
    const angle = Number(text);
    return Number.isFinite(angle) ? { angle } : null;
  }

  function zoneOffsetHours(timeZone, year, month, day) {
    const instant = Date.UTC(year, month - 1, day, 12);
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZone || undefined, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(instant));
    const p = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]));
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
    return (asUtc - instant) / 3600000;
  }

  function format(hours) {
    if (!Number.isFinite(hours)) return '--:--';
    const total = Math.round(fix(hours, 24) * 60) % 1440;
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  // date: { year, month, day } in the destination's local calendar.
  // method: { params: { Fajr, Isha, Maghrib? } }, school: 'STANDARD' | 'HANAFI',
  // offset: per-prayer minute adjustments as AlAdhan reports them.
  function compute({ lat, lon, date, timeZone, method, school, offset }) {
    const params = (method && method.params) || DEFAULT_METHOD.params;
    const fajrParam = parseParam(params.Fajr) || { angle: 18 };
    const ishaParam = parseParam(params.Isha) || { angle: 17 };
    const maghribParam = parseParam(params.Maghrib);
    const asrFactor = String(school || '').toUpperCase() === 'HANAFI' ? 2 : 1;
    const jDate = julian(date.year, date.month, date.day) - lon / (15 * 24);
    const tz = zoneOffsetHours(timeZone, date.year, date.month, date.day);

    const midDay = (t) => fix(12 - sunPosition(jDate + t).equation, 24);
    const sunAngleTime = (angle, t, beforeNoon) => {
      const decl = sunPosition(jDate + t).declination;
      const noon = midDay(t);
      const span = darccos((-dsin(angle) - dsin(decl) * dsin(lat)) / (dcos(decl) * dcos(lat))) / 15;
      return noon + (beforeNoon ? -span : span);
    };
    const asrTime = (factor, t) => {
      const decl = sunPosition(jDate + t).declination;
      return sunAngleTime(-darccot(factor + dtan(Math.abs(lat - decl))), t);
    };

    const riseSet = 0.833;
    const sunrise = sunAngleTime(riseSet, 6 / 24, true);
    const sunset = sunAngleTime(riseSet, 18 / 24);
    const times = {
      Fajr: fajrParam.angle != null ? sunAngleTime(fajrParam.angle, 5 / 24, true) : sunrise - fajrParam.minutes / 60,
      Sunrise: sunrise,
      Dhuhr: midDay(12 / 24),
      Asr: asrTime(asrFactor, 13 / 24),
      Sunset: sunset,
    };
    times.Maghrib = maghribParam?.angle != null ? sunAngleTime(maghribParam.angle, 18 / 24) : sunset + (maghribParam?.minutes || 0) / 60;
    times.Isha = ishaParam.angle != null ? sunAngleTime(ishaParam.angle, 18 / 24) : times.Maghrib + ishaParam.minutes / 60;

    // High-latitude safety (angle-based), the AlAdhan default.
    const night = fix(sunrise - sunset, 24);
    if (fajrParam.angle != null) {
      const portion = (fajrParam.angle / 60) * night;
      if (!Number.isFinite(times.Fajr) || fix(sunrise - times.Fajr, 24) > portion) times.Fajr = sunrise - portion;
    }
    if (ishaParam.angle != null) {
      const portion = (ishaParam.angle / 60) * night;
      if (!Number.isFinite(times.Isha) || fix(times.Isha - sunset, 24) > portion) times.Isha = sunset + portion;
    }

    const shift = tz - lon / 15;
    const result = {};
    Object.keys(times).forEach((key) => {
      const extra = Number(offset?.[key]) || 0;
      result[key] = format(times[key] + shift + extra / 60);
    });
    return result;
  }

  const api = { compute, zoneOffsetHours, DEFAULT_METHOD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SajadaPrayerCalc = api;
})(typeof self !== 'undefined' ? self : this);
