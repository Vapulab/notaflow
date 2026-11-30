import { useRef } from 'react';
import { api, type CepAnswer, type WorkSite } from '../api';
import { maskCep } from '../masks';
import { Field, Input } from '../ui';

// The obra block as typed; workSiteOf turns it into the body or the first missing field.
export interface WorkSiteDraft {
  kind: WorkSite['kind'];
  code: string;
  propertyRegistration: string;
  zip: string; // digits only
  street: string;
  number: string;
  complement: string;
  district: string;
}

export function emptyWorkSite(): WorkSiteDraft {
  return {
    kind: 'cno',
    code: '',
    propertyRegistration: '',
    zip: '',
    street: '',
    number: '',
    complement: '',
    district: '',
  };
}

export function workSiteDraft(site: WorkSite): WorkSiteDraft {
  const draft = { ...emptyWorkSite(), propertyRegistration: site.propertyRegistration ?? '' };
  if (site.kind !== 'address') return { ...draft, kind: site.kind, code: site.code };
  return {
    ...draft,
    kind: 'address',
    zip: site.zip,
    street: site.street,
    number: site.number,
    complement: site.complement ?? '',
    district: site.district,
  };
}

export function workSiteOf(draft: WorkSiteDraft): { site: WorkSite } | { missing: string } {
  const registration = draft.propertyRegistration.trim();
  const extra = registration ? { propertyRegistration: registration } : {};
  const code = draft.code.trim();
  if (draft.kind === 'cno') {
    return code
      ? { site: { kind: 'cno', code, ...extra } }
      : { missing: 'Informe o CNO ou CEI da obra.' };
  }
  if (draft.kind === 'cib') {
    return /^[0-9A-Za-z]{8}$/.test(code)
      ? { site: { kind: 'cib', code: code.toUpperCase(), ...extra } }
      : { missing: 'Informe o CIB da obra: 8 letras ou números.' };
  }
  const [street, number, district] = [
    draft.street.trim(),
    draft.number.trim(),
    draft.district.trim(),
  ];
  if (draft.zip.length !== 8 || !street || !number || !district) {
    return { missing: 'Informe o CEP, o logradouro, o número e o bairro da obra.' };
  }
  const complement = draft.complement.trim();
  return {
    site: {
      kind: 'address',
      zip: draft.zip,
      street,
      number,
      ...(complement ? { complement } : {}),
      district,
      ...extra,
    },
  };
}

const KINDS: [WorkSite['kind'], string][] = [
  ['cno', 'CNO ou CEI'],
  ['cib', 'CIB'],
  ['address', 'Endereço da obra'],
];

export function WorkSiteFields(props: {
  base: string;
  value: WorkSiteDraft;
  onChange: (next: WorkSiteDraft) => void;
}) {
  const { value } = props;
  const latest = useRef(value);
  latest.current = value;
  const set = (patch: Partial<WorkSiteDraft>) => props.onChange({ ...latest.current, ...patch });
  const check = workSiteOf(value);

  // Fills only an empty street or district; the obra address has no municipality.
  async function lookUpCep() {
    if (latest.current.zip.length !== 8) return;
    try {
      const found = await api.get<CepAnswer>(`${props.base}/cep/${latest.current.zip}`);
      const now = latest.current;
      set({
        street: now.street.trim() === '' ? found.street : now.street,
        district: now.district.trim() === '' ? found.district : now.district,
      });
    } catch {
      // The user types the address when the CEP is unknown.
    }
  }

  return (
    <fieldset className="flex flex-col gap-4 rounded border border-border p-4">
      <legend className="px-1 text-sm font-medium text-fg">Dados da obra</legend>
      <p className="text-sm text-muted">
        Este código de serviço exige a identificação da obra na nota.
      </p>
      <div className="flex flex-wrap gap-6" role="radiogroup" aria-label="Identificação da obra">
        {KINDS.map(([kind, label]) => (
          <label key={kind} className="flex items-center gap-2 text-sm text-fg">
            <input
              type="radio"
              name="work-site-kind"
              checked={value.kind === kind}
              onChange={() => set({ kind })}
            />
            {label}
          </label>
        ))}
      </div>
      {value.kind === 'cno' && (
        <Field label="CNO ou CEI da obra">
          <Input
            maxLength={30}
            value={value.code}
            onChange={(e) => set({ code: e.target.value })}
          />
        </Field>
      )}
      {value.kind === 'cib' && (
        <Field label="CIB da obra">
          <Input maxLength={8} value={value.code} onChange={(e) => set({ code: e.target.value })} />
        </Field>
      )}
      {value.kind === 'address' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="CEP da obra">
            <Input
              inputMode="numeric"
              value={maskCep(value.zip)}
              onChange={(e) => set({ zip: e.target.value.replace(/\D/g, '').slice(0, 8) })}
              onBlur={() => void lookUpCep()}
            />
          </Field>
          <Field label="Logradouro da obra">
            <Input
              maxLength={255}
              value={value.street}
              onChange={(e) => set({ street: e.target.value })}
            />
          </Field>
          <Field label="Número da obra">
            <Input
              maxLength={60}
              value={value.number}
              onChange={(e) => set({ number: e.target.value })}
            />
          </Field>
          <Field label="Complemento da obra">
            <Input
              maxLength={156}
              value={value.complement}
              onChange={(e) => set({ complement: e.target.value })}
            />
          </Field>
          <Field label="Bairro da obra">
            <Input
              maxLength={60}
              value={value.district}
              onChange={(e) => set({ district: e.target.value })}
            />
          </Field>
        </div>
      )}
      <Field label="Inscrição imobiliária (opcional)">
        <Input
          maxLength={30}
          value={value.propertyRegistration}
          onChange={(e) => set({ propertyRegistration: e.target.value })}
        />
      </Field>
      {'missing' in check && <p className="text-sm text-danger">{check.missing}</p>}
    </fieldset>
  );
}
