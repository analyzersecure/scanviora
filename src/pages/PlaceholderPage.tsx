import { useLanguage } from "../i18n/language";
import { Construction } from "lucide-react";

interface PlaceholderPageProps {
  title: string;
  description: string;
}

export default function PlaceholderPage({
  title,
  description,
}: PlaceholderPageProps) {
  const { t } = useLanguage();
  return (
    <div className="page">
      <header className="topbar">
        <div>
          <p className="eyebrow">Scanviora AI</p>
          <h1>{title}</h1>
          <p className="page-description">{description}</p>
        </div>
      </header>

      <div className="placeholder-card">
        <div className="placeholder-icon">
          <Construction size={30} />
        </div>

        <h2>{title}</h2>
        <p>{t("This module will be implemented in the next UI stage.")}</p>
      </div>
    </div>
  );
}