import type { Environment } from './types';

// nt004: NT 004 v2.0, schemas/; nt009: NT 009 release 1, schemas/nt009/; nt009v101: NT 009 v1.01 (release 2), schemas/nt009v101/. All keep versao 1.01.
export type DpsLayout = 'nt004' | 'nt009' | 'nt009v101';

// Produção restrita: comunicado of 2026-10-20. Production: CGNFS-e schedule of 2026-11-25 (moved from 2026-12-01).
const NT009_FROM: Record<Environment, number> = {
  producao_restrita: Date.parse('2026-10-20T00:00:00-03:00'),
  producao: Date.parse('2026-12-07T00:00:00-03:00'),
};

// productionFrom (NFSE_NT009_FROM) moves the production date without a deploy when the Sefin moves it again.
export function dpsLayout(
  environment: Environment,
  issuedAt: Date,
  v101 = false,
  productionFrom?: Date,
): DpsLayout {
  const from =
    environment === 'producao' && productionFrom
      ? productionFrom.getTime()
      : NT009_FROM[environment];
  if (issuedAt.getTime() < from) return 'nt004';
  return v101 ? 'nt009v101' : 'nt009';
}
