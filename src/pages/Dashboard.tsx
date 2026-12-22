import {
  ArrowRight, ArrowUpRight, BookOpenCheck, CheckCircle2, Cloud, Database,
  FileText, ScanLine, ShieldCheck, Smartphone, Sparkles, UsersRound,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useLanguage } from "../i18n/language";
import ContractTemplateLibrary from "../components/ContractTemplateLibrary";
import BlurReveal from "../components/reactbits/BlurReveal";
import SpotlightCard from "../components/reactbits/SpotlightCard";
import "./DashboardReactBits.css";

const freshCopy = {
  en: {
    eyebrow: "THE DOCUMENT WORKSPACE, REIMAGINED",
    heading: "Scanviora AI. Every document in one place.",
    subtitle: "Scan with your phone, recognize information, and organize clients and contracts — from one calm workspace.",
    launch: "Open scanner",
    phone: "Android & QR pairing",
    cloud: "Google Drive connected through your account",
    personal: "Private local archive",
    mainOverline: "YOUR STARTING POINT",
    archiveOverline: "ORGANIZE & REUSE",
    cloudOverline: "CONNECTED WORKSPACE",
    flowNote: "From photo to verified document",
    archiveNote: "One person. Their documents together.",
    cloudNote: "Browse and import existing files",
    security: "Your records stay in your workspace. Documents are saved only after you confirm them.",
  },
  ru: {
    eyebrow: "НОВОЕ РАБОЧЕЕ ПРОСТРАНСТВО",
    heading: "Scanviora AI. Документы под контролем.",
    subtitle: "Сканируйте документы, извлекайте данные с помощью AI и оформляйте договоры — в одной системе.",
    launch: "Открыть сканер",
    phone: "Android и QR-подключение",
    cloud: "Ваш Google Drive",
    personal: "Локальный архив документов",
    mainOverline: "НАЧНИТЕ ЗДЕСЬ",
    archiveOverline: "СОХРАНЯЙТЕ И ИСПОЛЬЗУЙТЕ",
    cloudOverline: "ОБЛАЧНОЕ ПРОСТРАНСТВО",
    flowNote: "От фотографии до проверенного документа",
    archiveNote: "Все документы клиента вместе",
    cloudNote: "Просмотр и импорт файлов",
    security: "Ваши данные остаются в рабочем пространстве. Документы сохраняются только после подтверждения.",
  },
  cs: {
    eyebrow: "NOVÁ PODOBA PRACOVNÍHO PROSTORU",
    heading: "Scanviora AI. Dokumenty pod kontrolou.",
    subtitle: "Skenujte telefonem, rozpoznávejte údaje a spravujte klienty i smlouvy v přehledném prostředí.",
    launch: "Otevřít skener",
    phone: "Android a QR párování",
    cloud: "Váš Disk Google",
    personal: "Místní archiv dokumentů",
    mainOverline: "ZAČNĚTE ZDE",
    archiveOverline: "UKLÁDEJTE A VYUŽÍVEJTE",
    cloudOverline: "CLOUDOVÉ PRACOVIŠTĚ",
    flowNote: "Od fotografie k ověřenému dokladu",
    archiveNote: "Všechny doklady osoby pohromadě",
    cloudNote: "Procházení a import souborů",
    security: "Vaše data zůstávají v pracovním prostoru. Dokumenty se ukládají až po vašem potvrzení.",
  },
} as const;

export default function Dashboard() {
  const { language, t } = useLanguage();
  const c = freshCopy[language];

  return (
    <main className="rb-workspace">
      <section className="rb-hero" aria-labelledby="rb-page-title">
        <div className="rb-hero-ambient" aria-hidden="true" />
        <div className="rb-hero-grid" aria-hidden="true" />
        <div className="rb-hero-content">
          <BlurReveal delay={.05}>
            <div className="rb-eyebrow"><Sparkles size={15} aria-hidden="true" />{c.eyebrow}</div>
          </BlurReveal>
          <BlurReveal delay={.13}>
            <h1 id="rb-page-title">{c.heading}</h1>
          </BlurReveal>
          <BlurReveal delay={.25}>
            <p>{c.subtitle}</p>
          </BlurReveal>
          <BlurReveal delay={.34}>
            <div className="rb-hero-actions">
              <Link to="/new" className="rb-primary-action">
                <ScanLine size={18} aria-hidden="true" /> {c.launch} <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <span className="rb-hero-caption"><ShieldCheck size={15} aria-hidden="true" /> {c.personal}</span>
            </div>
          </BlurReveal>
        </div>
        <div className="rb-hero-visual" aria-hidden="true">
          <div className="rb-orbit rb-orbit-outer" />
          <div className="rb-orbit rb-orbit-inner" />
          <div className="rb-document-card rb-document-back"><FileText size={23} /></div>
          <div className="rb-document-card rb-document-front"><ScanLine size={36} /><span>Scanviora AI</span><div className="rb-document-line"/><div className="rb-document-line short"/></div>
          <div className="rb-floating-badge rb-floating-badge-one"><Smartphone size={16} /></div>
          <div className="rb-floating-badge rb-floating-badge-two"><CheckCircle2 size={17}/></div>
        </div>
      </section>

      <section className="rb-journeys" aria-label={t("Scanviora AI Workspace")}>
        <SpotlightCard className="rb-journey rb-journey-main" spotlightColor="rgba(105, 142, 255, 0.19)">
          <Link to="/new" className="rb-journey-link">
            <div className="rb-card-top"><span className="rb-card-icon blue"><ScanLine size={27}/></span><span className="rb-card-overline">{c.mainOverline}</span></div>
            <div className="rb-card-bottom"><div><h2>{t("Main Workplace")}</h2><p>{t("Scan a document, recognize the person, review the data and continue working with contracts and documents.")}</p></div>
              <div className="rb-process"><span>{t("Scan")}</span><i/><span>{t("AI recognition")}</span><i/><span>{t("Review")}</span><i/><span>PDF</span></div>
              <div className="rb-card-cta"><span>{t("Start working")}</span><ArrowUpRight size={20}/></div>
            </div>
          </Link>
        </SpotlightCard>

        <SpotlightCard className="rb-journey rb-journey-people" spotlightColor="rgba(79, 206, 184, 0.14)">
          <Link to="/counterparties" className="rb-journey-link">
            <div className="rb-card-top"><span className="rb-card-icon green"><UsersRound size={25}/></span><span className="rb-card-overline">{c.archiveOverline}</span></div>
            <div className="rb-card-bottom"><div><h2>{t("Counterparties")}</h2><p>{t("Scan and save identity documents without creating a contract. Reuse them later whenever you need.")}</p></div>
              <div className="rb-card-meta"><BookOpenCheck size={17}/><span>{c.archiveNote}</span></div>
              <div className="rb-card-cta"><span>{t("Open archive")}</span><ArrowUpRight size={20}/></div>
            </div>
          </Link>
        </SpotlightCard>

        <SpotlightCard className="rb-journey rb-journey-cloud" spotlightColor="rgba(181, 144, 255, 0.16)">
          <Link to="/cloud-storage" className="rb-journey-link">
            <div className="rb-card-top"><span className="rb-card-icon violet"><Cloud size={26}/></span><span className="rb-card-overline">{c.cloudOverline}</span></div>
            <div className="rb-card-bottom"><div><h2>{t("Cloud Storage")}</h2><p>{t("Browse your Google Drive files and folders in one place. Find documents, PDFs and scans when you need them.")}</p></div>
              <div className="rb-card-meta"><Cloud size={17}/><span>{c.cloudNote}</span></div>
              <div className="rb-card-cta"><span>{t("Explore cloud files")}</span><ArrowUpRight size={20}/></div>
            </div>
          </Link>
        </SpotlightCard>
      </section>
      <section className="rb-template-library" style={{ width: "100%", margin: "28px auto 0" }} aria-label={language === "ru" ? "Сохранённые шаблоны договоров" : language === "cs" ? "Uložené šablony smluv" : "Saved contract templates"}>
        <ContractTemplateLibrary placement="dashboard" />
      </section>
      <section className="rb-assurance"><span className="rb-assurance-icon"><Database size={18}/></span><span>{c.security}</span><CheckCircle2 size={17} className="rb-assurance-check" aria-hidden="true" /></section>
    </main>
  );
}
