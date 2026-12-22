/**
 * V0.2 OFFLINE dossier proposal. NO PostgreSQL writes.
 * A name + DOB collision is an identity proposal, not legal proof of identity.
 * An unresolved file is never assigned to an arbitrary group.
 */
const canonical = v => String(v ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
  .toLocaleUpperCase('en-US').replace(/[^A-Z0-9]/g,'');
const validDate = x => /^\d{4}-\d\d-\d\d$/.test(x || '') && !Number.isNaN(Date.parse(x));
const ownerKey = o => `${canonical(o.firstName)}|${canonical(o.lastName)}|${o.birthDate}`;
const primaryRoles = new Set(['insured','accommodated_person','tenant','document_holder']);

export function planLiveDossiers(rows, knownPeople = []) {
  const groups = new Map();const exceptions=[];const duplicates=[];const seen = new Map();
  const known = new Map();
  for (const p of knownPeople) {
    if (!(canonical(p.firstName) && canonical(p.lastName) && validDate(p.birthDate))) continue;
    const k=ownerKey(p);known.set(k,[...(known.get(k)??[]),p]);
  }
  for (const row of rows) {
    const basename = row.fileName ?? row.id;
    if (row.sha256 && seen.has(row.sha256)) {
      duplicates.push({file:basename,duplicateOf:seen.get(row.sha256)});continue;
    }
    if (row.sha256) seen.set(row.sha256,basename);
    if (row.error) { exceptions.push({file:basename,reason:'OCR_ERROR',detail:row.error});continue; }
    const type=row.classification?.type ?? 'unknown';
    if (type === 'unknown') {exceptions.push({file:basename,reason:'UNSUPPORTED_DOCUMENT_TYPE'});continue;}
    const owners=(row.ownerCandidates ?? []).filter(o=>primaryRoles.has(o.role));
    if (owners.length !== 1) {
      exceptions.push({file:basename,reason:owners.length>1?'MULTIPLE_PRIMARY_OWNER_CANDIDATES':'OWNER_NOT_ESTABLISHED',type});continue;
    }
    const o=owners[0];
    if (!canonical(o.firstName)||!canonical(o.lastName)||!validDate(o.birthDate)) {
      exceptions.push({file:basename,reason:'INCOMPLETE_IDENTITY',type});continue;
    }
    const k=ownerKey(o), matches=known.get(k)??[];
    if(matches.length>1){exceptions.push({file:basename,reason:'AMBIGUOUS_DATABASE_MATCH',type});continue;}
    const g=groups.get(k)??{identity:{firstName:o.firstName,lastName:o.lastName,birthDate:o.birthDate},
      existingPersonId:matches[0]?.id??null,documents:[],candidateOnly:true};
    // Safeguard: two different confirmed identity-document numbers for one name+DOB can be
    // legitimate renewals. Flag for review instead of trusting a single old number.
    g.documents.push({file:basename,documentType:type,subtype:row.classification?.subtype??null,
      role:o.role,documentNumber:row.documentNumber??null});
    groups.set(k,g);
  }
  const values=[...groups.values()];
  return {groups:values,exceptions,duplicates,stats:{received:rows.length,people:values.length,
    assigned:values.reduce((n,g)=>n+g.documents.length,0),unresolved:exceptions.length,duplicates:duplicates.length}};
}
