/** DOC SCAN HPP (pracovní smlouva) domain; no database access here. */
export const HPP_TEMPLATE_VERSION = "0.7.9";
export type HppContractData = {
  employerName: string;
  employerIco: string;
  employerAddress: string;
  employerRepresentative: string;
  employeeFirstName: string;
  employeeLastName: string;
  employeeBirthDate: string;
  employeeAddress: string;
  jobTitle: string;
  placeOfWork: string;
  startDate: string;
  employmentTerm: "indefinite" | "fixed";
  endDate: string;
  weeklyHours: number;
  grossMonthlySalary: number;
  salaryPaymentDay: number;
  probationMonths: number;
  isManager: boolean;
  signaturePlace: string;
  signatureDate: string;
  notes: string;
};
export type HppIssue = { field: keyof HppContractData | "general"; message: string };
export type HppValidation = { errors: HppIssue[]; warnings: HppIssue[] };

const text = (v: unknown, limit = 400): string =>
  typeof v === "string" ? v.replace(/\0/g, "").trim().slice(0, limit) : "";
const num = (v: unknown, fallback = 0): number => {
  const x = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(x) ? x : fallback;
};
export const validIsoDate = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export function normalizeHpp(raw: unknown): HppContractData {
  const r = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  return {
    employerName: text(r.employerName, 180), employerIco: text(r.employerIco, 16),
    employerAddress: text(r.employerAddress, 300), employerRepresentative: text(r.employerRepresentative, 180),
    employeeFirstName: text(r.employeeFirstName, 120), employeeLastName: text(r.employeeLastName, 120),
    employeeBirthDate: text(r.employeeBirthDate, 10), employeeAddress: text(r.employeeAddress, 300),
    jobTitle: text(r.jobTitle, 180), placeOfWork: text(r.placeOfWork, 300),
    startDate: text(r.startDate, 10), employmentTerm: r.employmentTerm === "fixed" ? "fixed" : "indefinite",
    endDate: text(r.endDate, 10), weeklyHours: num(r.weeklyHours),
    grossMonthlySalary: num(r.grossMonthlySalary), salaryPaymentDay: num(r.salaryPaymentDay),
    probationMonths: num(r.probationMonths), isManager: r.isManager === true,
    signaturePlace: text(r.signaturePlace, 140), signatureDate: text(r.signatureDate, 10),
    notes: text(r.notes, 1200),
  };
}
export function validateHpp(v: HppContractData): HppValidation {
  const errors: HppIssue[] = [], warnings: HppIssue[] = [];
  const required: Array<keyof HppContractData> = [
    "employerName", "employerAddress", "employeeFirstName", "employeeLastName", "jobTitle", "placeOfWork", "startDate",
  ];
  for (const k of required) if (!String(v[k]).trim()) errors.push({ field: k, message: "Обязательное поле" });
  if (v.employerIco && !/^\d{8}$/.test(v.employerIco)) errors.push({ field: "employerIco", message: "IČO: 8 цифр" });
  if (v.startDate && !validIsoDate(v.startDate)) errors.push({ field: "startDate", message: "Некорректная дата начала" });
  if (v.employeeBirthDate && !validIsoDate(v.employeeBirthDate)) errors.push({ field: "employeeBirthDate", message: "Некорректная дата рождения" });
  if (v.signatureDate && !validIsoDate(v.signatureDate)) errors.push({ field: "signatureDate", message: "Некорректная дата подписания" });
  if (v.employmentTerm === "fixed") {
    if (!validIsoDate(v.endDate) || (!!v.startDate && v.endDate < v.startDate))
      errors.push({ field: "endDate", message: "Для doba určitá нужна корректная дата окончания после начала" });
  }
  if (!(v.weeklyHours > 0 && v.weeklyHours <= 40)) errors.push({ field: "weeklyHours", message: "Укажи от 1 до 40 часов в неделю" });
  if (!(v.grossMonthlySalary > 0 && v.grossMonthlySalary <= 1e8)) errors.push({ field: "grossMonthlySalary", message: "Укажи положительную брутто-зарплату в Kč" });
  if (!Number.isInteger(v.salaryPaymentDay) || v.salaryPaymentDay < 1 || v.salaryPaymentDay > 28)
    errors.push({ field: "salaryPaymentDay", message: "День выплаты должен быть 1–28" });
  if (!Number.isInteger(v.probationMonths) || v.probationMonths < 0 || v.probationMonths > (v.isManager ? 8 : 4))
    errors.push({ field: "probationMonths", message: v.isManager ? "Максимум 8 месяцев для руководителя" : "Максимум 4 месяца" });
  if (v.employmentTerm === "fixed" && validIsoDate(v.startDate) && validIsoDate(v.endDate) && v.probationMonths > 0) {
    const [yy, mm, dd] = v.startDate.split("-").map(Number);
    const monthZero = mm - 1 + (2 * v.probationMonths);
    const targetYear = yy + Math.floor(monthZero / 12);
    const targetMonthZero = ((monthZero % 12) + 12) % 12;
    const endOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthZero + 1, 0)).getUTCDate();
    const twiceProbationEnd = Date.UTC(targetYear, targetMonthZero, Math.min(dd, endOfTargetMonth));
    if (twiceProbationEnd > Date.parse(v.endDate) + 86400000)
      errors.push({ field: "probationMonths", message: "Испытательный срок не может превышать половину срока договора" });
  }
  if (validIsoDate(v.startDate) && v.startDate.startsWith("2026-") && v.weeklyHours === 40 && v.grossMonthlySalary > 0 && v.grossMonthlySalary < 22400)
    warnings.push({field:"grossMonthlySalary",message:"При 40 ч/нед в 2026 году сумма ниже минимальной месячной зарплаты 22 400 Kč; проверь условия"});
  if (!v.employeeAddress) warnings.push({field:"employeeAddress",message:"Адрес работника не указан"});
  if (!v.employerRepresentative) warnings.push({field:"employerRepresentative",message:"Представитель работодателя не указан"});
  if (!v.signaturePlace || !v.signatureDate) warnings.push({field:"general",message:"Перед подписанием заполни место и дату"});
  if (v.employmentTerm === "fixed") warnings.push({field:"general",message:"Проверь основания и ограничения повторного заключения срочного трудового договора"});
  return { errors, warnings };
}
export function czDate(iso: string): string {
  if (!validIsoDate(iso)) return "________________";
  const [y, m, d] = iso.split("-");
  return `${Number(d)}. ${Number(m)}. ${y}`;
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] || c));
// Values sit directly on a drawn baseline; long runs of underscore characters are never needed.
const show = (s: string) => s.trim()
  ? `<span class="hpp-filled-inline">${esc(s)}</span>`
  : '<span class="hpp-writing-line" aria-hidden="true"></span>';

/** HTML is an immutable draft snapshot stored in Contract.data; never interpreted as input for SQL. */
export function renderHppHtml(v: HppContractData): string {
  const salary = `${new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: 2 }).format(v.grossMonthlySalary)} Kč`;
  const term = v.employmentTerm === "fixed" ? `na dobu určitou do ${czDate(v.endDate)}.` : "na dobu neurčitou.";
  const probation = v.probationMonths > 0
    ? `Smluvní strany sjednávají zkušební dobu v délce ${v.probationMonths} ${v.probationMonths === 1 ? "měsíce" : "měsíců"} ode dne vzniku pracovního poměru, v mezích § 35 zákoníku práce.`
    : "Smluvní strany nesjednávají zkušební dobu.";
  return `<article class="hpp-legal-document" lang="cs">
<h1>PRACOVNÍ SMLOUVA</h1>
<p class="hpp-subtitle">uzavřená podle § 34 zákona č. 262/2006 Sb., zákoníku práce, v platném znění</p>
<h2>Smluvní strany</h2>
<p><strong>Zaměstnavatel:</strong> ${show(v.employerName)}<br>
<strong>IČO:</strong> ${show(v.employerIco)}<br>
<strong>Sídlo:</strong> ${show(v.employerAddress)}<br>
<strong>Zastoupený:</strong> ${show(v.employerRepresentative)}<br>(dále jen „zaměstnavatel“)</p>
<p><strong>Zaměstnanec:</strong> ${show(`${v.employeeFirstName} ${v.employeeLastName}`.trim())}<br>
<strong>Datum narození:</strong> ${v.employeeBirthDate ? czDate(v.employeeBirthDate) : "________________"}<br>
<strong>Bydliště:</strong> ${show(v.employeeAddress)}<br>(dále jen „zaměstnanec“)</p>
<h2>Článek I. Druh práce</h2>
<p>Zaměstnanec se zavazuje pro zaměstnavatele vykonávat druh práce: <strong>${show(v.jobTitle)}</strong>. Zaměstnavatel se zavazuje přidělovat zaměstnanci práci podle této smlouvy.</p>
<h2>Článek II. Místo výkonu práce</h2>
<p>Místem výkonu práce je: <strong>${show(v.placeOfWork)}</strong>.</p>
<h2>Článek III. Den nástupu a doba trvání</h2>
<p>Den nástupu do práce je <strong>${czDate(v.startDate)}</strong>. Pracovní poměr se sjednává <strong>${esc(term)}</strong></p>
<h2>Článek IV. Pracovní doba</h2>
<p>Sjednaná týdenní pracovní doba činí <strong>${esc(v.weeklyHours)} hodin</strong>. Rozvržení směn určuje zaměstnavatel v souladu s právními předpisy.</p>
<h2>Článek V. Mzda</h2>
<p>Za vykonanou práci náleží zaměstnanci měsíční mzda ve výši <strong>${show(salary)} hrubého</strong> při sjednaném rozsahu pracovní doby. Mzda je splatná po vykonání práce v souladu se zákoníkem práce; pravidelný výplatní termín je <strong>${esc(v.salaryPaymentDay)}. den</strong> následujícího kalendářního měsíce. Zákonné příplatky a náhrady mzdy se řídí příslušnými právními předpisy.</p>
<h2>Článek VI. Zkušební doba</h2><p>${esc(probation)}</p>
<h2>Článek VII. Další podmínky</h2>
<p>Práva a povinnosti smluvních stran, dovolená, překážky v práci, bezpečnost a ochrana zdraví při práci a skončení pracovního poměru se řídí zákoníkem práce a souvisejícími právními předpisy.</p>
${v.notes ? `<h2>Článek VIII. Zvláštní ujednání</h2><p>${esc(v.notes).replace(/\n/g,"<br>")}</p>` : ""}
<h2>Závěrečná ustanovení</h2>
<p>Tato smlouva je vyhotovena ve dvou stejnopisech, z nichž každá smluvní strana obdrží jeden. Změny smlouvy vyžadují písemnou dohodu obou smluvních stran, nestanoví-li zákon jinak. Smluvní strany prohlašují, že si smlouvu přečetly a souhlasí s jejím obsahem.</p>
<p>V ${show(v.signaturePlace)} dne ${v.signatureDate ? czDate(v.signatureDate) : "________________"}</p>
<div class="hpp-signatures"><div>................................................<br>Zaměstnavatel</div><div>................................................<br>Zaměstnanec</div></div>
</article>`;
}
