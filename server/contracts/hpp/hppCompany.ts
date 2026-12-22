/** Normalize the public ARES response; never treat registry data as verified signing authority. */
export type AresEmployer = { ico: string; name: string; address: string; dic: string };
export function parseAresEmployer(raw: unknown): AresEmployer {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string,unknown>;
  const sidlo = (obj.sidlo && typeof obj.sidlo === "object" ? obj.sidlo : {}) as Record<string,unknown>;
  const clean = (v:unknown):string => typeof v === "string" ? v.trim().slice(0,320) : "";
  const address = clean(sidlo.textovaAdresa) || [sidlo.nazevUlice,sidlo.cisloDomovni,sidlo.nazevObce,sidlo.psc]
    .map(clean).filter(Boolean).join(", ");
  return {ico:clean(obj.ico),name:clean(obj.obchodniJmeno) || clean(obj.nazev),address,dic:clean(obj.dic)};
}
