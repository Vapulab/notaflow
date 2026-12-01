import type { Environment } from './types';

// nt004: NT 004 v2.0, schemas/; nt009: NT 009 release 1, schemas/nt009/; nt009v101: NT 009 v1.01 (Anexo VI v1.04.01), no XSD yet. All keep versao 1.01.
export type DpsLayout = 'nt004' | 'nt009' | 'nt009v101';

// CGNFS-e comunicado of 2026-10-20: produção restrita has release 1 from that day, production from 2026-12-01.
const NT009_FROM: Record<Environment, number> = {
  producao_restrita: Date.parse('2026-10-20T00:00:00-03:00'),
  producao: Date.parse('2026-12-01T00:00:00-03:00'),
};

// v101 is a switch, not a date: the Sefin has not published when the v1.01 layout (release 2) starts.
export function dpsLayout(environment: Environment, issuedAt: Date, v101 = false): DpsLayout {
  if (issuedAt.getTime() < NT009_FROM[environment]) return 'nt004';
  return v101 ? 'nt009v101' : 'nt009';
}
