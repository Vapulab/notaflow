import type { SefinApi } from '@notaflow/core';
import type { Environment } from './types';

// nt004: NT 004 v2.0, schemas/; nt009: NT 009 release 1, schemas/nt009/ (no API picks it any more); nt009v101: NT 009 v1.01, schemas/nt009v101/; nt009v102: layout 1.02, schemas/nt009v102/.
export type DpsLayout = 'nt004' | 'nt009' | 'nt009v101' | 'nt009v102';

// The Sefin v2 takes only layout 1.02; the v1 API keeps 1.01 (NT 004 in production, NT 009 v1.01 in produção restrita).
export function dpsLayout(environment: Environment, sefinApi: SefinApi): DpsLayout {
  if (sefinApi === 'v2') return 'nt009v102';
  return environment === 'producao' ? 'nt004' : 'nt009v101';
}

export function schemaVersion(layout: DpsLayout): '1.01' | '1.02' {
  return layout === 'nt009v102' ? '1.02' : '1.01';
}

// nt009v101 and nt009v102 share one element structure.
export function isV101Shape(layout: DpsLayout): boolean {
  return layout === 'nt009v101' || layout === 'nt009v102';
}
