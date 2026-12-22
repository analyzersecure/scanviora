type UnknownRecord = Record<string, unknown>;

export type AresRepresentative = {
  representativeName: string;
  representativeTitle: string;
  representativeCandidates: string[];
  representativeSource: 'ARES VR' | null;
};

const obj = (value: unknown): UnknownRecord =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : {};

function text(value: unknown, max = 160): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

function displayName(value: string): string {
  return value.toLocaleLowerCase('cs-CZ').replace(/(^|[\s-])(\p{L})/gu, (_, prefix: string, letter: string) =>
    prefix + letter.toLocaleUpperCase('cs-CZ'));
}

function instrumentalTitle(functionName: string): string {
  const value = functionName.trim().toLocaleLowerCase('cs-CZ');
  if (!value) return '';
  if (/^jednatel(?:ka)?$/.test(value)) return 'jednatelem společnosti';
  if (/^člen(?:ka)? představenstva$/.test(value)) return 'členem představenstva';
  if (/^předseda představenstva$/.test(value)) return 'předsedou představenstva';
  if (/^místopředseda představenstva$/.test(value)) return 'místopředsedou představenstva';
  if (/^ředitel(?:ka)?$/.test(value)) return 'ředitelem společnosti';
  if (/^prokurista$/.test(value)) return 'prokuristou společnosti';
  if (/(?:em|ou)$/.test(value)) return value;
  return '';
}

function memberName(member: UnknownRecord): string {
  const person = obj(member.fyzickaOsoba ?? member.pravnickaOsoba);
  const firstName = text(person.jmeno, 80);
  const lastName = text(person.prijmeni, 80);
  return displayName([firstName, lastName].filter(Boolean).join(' '));
}

export function extractAresRepresentative(raw: unknown): AresRepresentative {
  const candidates = new Map<string, { name: string; title: string }>();
  const records = Array.isArray(obj(raw).zaznamy) ? obj(raw).zaznamy as unknown[] : [];
  for (const rawRecord of records) {
    const record = obj(rawRecord);
    const organs = Array.isArray(record.statutarniOrgany) ? record.statutarniOrgany : [];
    for (const rawOrgan of organs) {
      const organ = obj(rawOrgan);
      if (organ.typOrganu && String(organ.typOrganu).toUpperCase() !== 'STATUTARNI_ORGAN') continue;
      const members = Array.isArray(organ.clenoveOrganu) ? organ.clenoveOrganu : [];
      for (const rawMember of members) {
        const member = obj(rawMember);
        const membership = obj(member.clenstvi);
        const functionRecord = obj(membership.funkce);
        if (text(functionRecord.zanikFunkce)) continue;
        const name = memberName(member);
        const title = instrumentalTitle(text(functionRecord.nazev, 120));
        if (!name) continue;
        const key = name.toLocaleLowerCase('cs-CZ');
        const current = candidates.get(key);
        if (!current || (!current.title && title)) candidates.set(key, { name, title });
      }
    }
  }
  const unique = [...candidates.values()];
  if (unique.length === 1) {
    return {
      representativeName: unique[0].name,
      representativeTitle: unique[0].title,
      representativeCandidates: [unique[0].name],
      representativeSource: 'ARES VR',
    };
  }
  return {
    representativeName: '',
    representativeTitle: '',
    representativeCandidates: unique.map(item => item.name),
    representativeSource: unique.length ? 'ARES VR' : null,
  };
}
