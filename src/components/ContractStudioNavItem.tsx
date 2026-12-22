import { FilePenLine } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useLanguage } from "../i18n/language";

const labels = {
  ru: { name: "Конструктор договоров", description: "Шаблоны DPP / HPP" },
  cs: { name: "Editor smluv", description: "Šablony DPP / HPP" },
  en: { name: "Contract Studio", description: "DPP / HPP" },
} as const;

/** Dedicated menu entry matching existing Scanviora AI AppLayout navigation. */
export default function ContractStudioNavItem() {
  const { language } = useLanguage();
  const copy = labels[language] ?? labels.en;
  return (
    <NavLink
      to="/contract-templates"
      className={({ isActive }) => `nav-item ${isActive ? "nav-item-active" : ""}`}
    >
      <div className="nav-icon"><FilePenLine size={20} strokeWidth={1.9} /></div>
      <div className="nav-copy"><strong>{copy.name}</strong><span>{copy.description}</span></div>
    </NavLink>
  );
}
