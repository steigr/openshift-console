/**
 * Minimal evaluator for the cron expressions trivy-operator schedules compliance reports with
 * (`spec.cron`, parsed there by gorhill/cronexpr): five fields (minute hour day-of-month month
 * day-of-week) with `*`, ranges, lists, steps and month/day names, plus the @hourly-style macros.
 * Times are UTC, like the operator's. Unsupported syntax (seconds/year fields, L, W, #) yields
 * undefined rather than a guess.
 */

type Field = { values: Set<number>; any: boolean };

export type CronSchedule = {
  minute: Field;
  hour: Field;
  dayOfMonth: Field;
  month: Field;
  dayOfWeek: Field;
};

const MACROS: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const parseField = (text: string, min: number, max: number, names?: string[], nameOffset = 0): Field | undefined => {
  const values = new Set<number>();
  const value = (token: string): number | undefined => {
    const named = names?.indexOf(token.toLowerCase());
    if (named !== undefined && named >= 0) {
      return named + nameOffset;
    }
    return /^\d+$/.test(token) ? Number(token) : undefined;
  };
  for (const part of text.split(',')) {
    const [range, stepText] = part.split('/');
    const step = stepText === undefined ? 1 : /^\d+$/.test(stepText) ? Number(stepText) : NaN;
    if (!(step >= 1)) {
      return undefined;
    }
    let from: number;
    let to: number;
    if (range === '*' || range === '?') {
      [from, to] = [min, max];
    } else {
      const [a, b] = range.split('-');
      from = value(a);
      to = b === undefined ? (stepText === undefined ? from : max) : value(b);
    }
    if (from === undefined || to === undefined || from < min || to > max || from > to) {
      return undefined;
    }
    for (let v = from; v <= to; v += step) {
      values.add(v);
    }
  }
  return { values, any: text === '*' || text === '?' };
};

export const parseCron = (expression: string | undefined): CronSchedule | undefined => {
  const text = (expression ?? '').trim();
  const fields = (MACROS[text.toLowerCase()] ?? text).split(/\s+/);
  if (fields.length !== 5) {
    return undefined;
  }
  const minute = parseField(fields[0], 0, 59);
  const hour = parseField(fields[1], 0, 23);
  const dayOfMonth = parseField(fields[2], 1, 31);
  const month = parseField(fields[3], 1, 12, MONTHS, 1);
  const dayOfWeek = parseField(fields[4], 0, 7, DAYS);
  if (!minute || !hour || !dayOfMonth || !month || !dayOfWeek) {
    return undefined;
  }
  if (dayOfWeek.values.has(7)) {
    dayOfWeek.values.add(0);
  }
  return { minute, hour, dayOfMonth, month, dayOfWeek };
};

// As in Vixie cron and cronexpr: when both day fields are restricted, either may match.
const dayMatches = (s: CronSchedule, d: Date): boolean => {
  const dom = s.dayOfMonth.values.has(d.getUTCDate());
  const dow = s.dayOfWeek.values.has(d.getUTCDay());
  if (s.dayOfMonth.any || s.dayOfWeek.any) {
    return dom && dow;
  }
  return dom || dow;
};

const MINUTE = 60_000;

/** First matching minute strictly after `after` (cronexpr's Next), or undefined within ~5 years. */
export const nextCronTime = (expression: string | undefined, after: Date): Date | undefined => {
  const s = parseCron(expression);
  if (!s || Number.isNaN(after?.getTime())) {
    return undefined;
  }
  const t = new Date(Math.floor(after.getTime() / MINUTE) * MINUTE + MINUTE);
  const limit = after.getTime() + 5 * 366 * 24 * 60 * MINUTE;
  while (t.getTime() <= limit) {
    if (!s.month.values.has(t.getUTCMonth() + 1) || !dayMatches(s, t)) {
      t.setUTCHours(24, 0, 0, 0);
    } else if (!s.hour.values.has(t.getUTCHours())) {
      t.setUTCHours(t.getUTCHours() + 1, 0, 0, 0);
    } else if (!s.minute.values.has(t.getUTCMinutes())) {
      t.setTime(t.getTime() + MINUTE);
    } else {
      return t;
    }
  }
  return undefined;
};
