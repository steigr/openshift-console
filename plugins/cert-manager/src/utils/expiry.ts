import * as React from 'react';
import { consoleFetchJSON } from '@openshift-console/dynamic-plugin-sdk';

import { consolePath } from './consolePath';

// Mirrors api/config.go's ExpiryConfig, served by the backend at /config.json.
export type ExpiryConfig = {
  criticalRemainingSeconds: number;
  criticalDatesGraceSeconds?: number;
  criticalDates: { from: { month: number; day: number }; to: { month: number; day: number } }[];
};

export type ExpiryStatus = 'ok' | 'expired' | 'expiring' | 'criticalDate';

const CONFIG_URL = '/api/plugins/cert-manager-console-plugin/config.json';

let config: Promise<ExpiryConfig> | undefined;

// Fetched once per page load; a failed fetch is not cached so the next
// caller retries.
const loadExpiryConfig = (): Promise<ExpiryConfig> => {
  config ??= Promise.resolve()
    .then(() => consoleFetchJSON(consolePath(CONFIG_URL)) as Promise<ExpiryConfig>)
    .catch((e: unknown) => {
      config = undefined;
      throw e;
    });
  return config;
};

export const useExpiryConfig = (): ExpiryConfig | undefined => {
  const [cfg, setCfg] = React.useState<ExpiryConfig>();
  React.useEffect(() => {
    let cancelled = false;
    loadExpiryConfig()
      .then((c) => !cancelled && setCfg(c))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return cfg;
};

const key = (month: number, day: number): number => month * 100 + day;

// Day-of-year match against the configured ranges, evaluated in UTC like
// the backend documents. A range whose start is after its end wraps over the
// new year.
export const inCriticalDates = (notAfter: Date, cfg: ExpiryConfig): boolean => {
  const k = key(notAfter.getUTCMonth() + 1, notAfter.getUTCDate());
  return (cfg.criticalDates ?? []).some(({ from, to }) => {
    const f = key(from.month, from.day);
    const t = key(to.month, to.day);
    return f <= t ? k >= f && k <= t : k >= f || k <= t;
  });
};

export const getExpiryStatus = (
  notAfter: string | undefined,
  cfg: ExpiryConfig | undefined,
  now: number = Date.now(),
): ExpiryStatus => {
  if (!notAfter) {
    return 'ok';
  }
  const date = new Date(notAfter);
  if (Number.isNaN(date.getTime())) {
    return 'ok';
  }
  if (date.getTime() <= now) {
    return 'expired';
  }
  if (!cfg) {
    return 'ok';
  }
  if (cfg.criticalRemainingSeconds > 0 && date.getTime() - now <= cfg.criticalRemainingSeconds * 1000) {
    return 'expiring';
  }
  // A critical expiry date only matters once the certificate is within the
  // grace period of it (0 = from issuance); older certs stay ok.
  const grace = (cfg.criticalDatesGraceSeconds ?? 0) * 1000;
  const withinGrace = grace === 0 || date.getTime() - now <= grace;
  return withinGrace && inCriticalDates(date, cfg) ? 'criticalDate' : 'ok';
};
