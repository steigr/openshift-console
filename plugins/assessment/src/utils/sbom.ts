import type { CycloneDXComponent, CycloneDXLicense } from '../types';
import { containsText } from './report';

export type SbomComponent = {
  ref: string;
  name: string;
  version: string;
  type: string;
  // Trivy's package type (apk, gobinary, jar, ...), from the aquasecurity:trivy:PkgType property.
  pkgType: string;
  licenses: string;
  purl: string;
};

const PKG_TYPE = 'aquasecurity:trivy:PkgType';
// Operating systems carry the distribution in aquasecurity:trivy:Type instead.
const TYPE = 'aquasecurity:trivy:Type';

const licenseName = (l: CycloneDXLicense): string => l?.expression || l?.license?.id || l?.license?.name || '';

const property = (c: CycloneDXComponent, name: string): string =>
  c?.properties?.find((p) => p.name === name)?.value ?? '';

/** Flattens the CycloneDX components of an (Cluster)SbomReport into table rows. */
export const sbomComponents = (components: CycloneDXComponent[] | null | undefined): SbomComponent[] =>
  (components ?? []).map((c, i) => ({
    ref: c['bom-ref'] || `${c.name}@${c.version}#${i}`,
    name: c.name ?? '',
    version: c.version ?? '',
    type: c.type ?? '',
    pkgType: property(c, PKG_TYPE) || property(c, TYPE),
    licenses: (c.licenses ?? []).map(licenseName).filter(Boolean).join(', '),
    purl: c.purl ?? '',
  }));

/** Component types present, with their counts, in first-seen order. */
export const componentTypes = (rows: SbomComponent[]): { type: string; count: number }[] => {
  const counts = new Map<string, number>();
  rows.forEach((r) => counts.set(r.type || '-', (counts.get(r.type || '-') ?? 0) + 1));
  return [...counts.entries()].map(([type, count]) => ({ type, count }));
};

/** Rows of a selected type (all while none is selected) whose name, version, package type, license or purl contains `text`. */
export const filterComponents = (rows: SbomComponent[], types: string[], text: string): SbomComponent[] =>
  rows.filter(
    (r) =>
      (!types.length || types.includes(r.type || '-')) &&
      containsText([r.name, r.version, r.pkgType, r.licenses, r.purl].join(' '), text),
  );
