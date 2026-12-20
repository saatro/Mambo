import React from "react";
import { Link } from "react-router-dom";
import { LEGAL_LINKS } from "../legal/legalContent";
import "../pages/LegalPages.css";

/**
 * Rangée de liens juridiques à placer en bas des pages de connexion, du menu latéral, etc.
 *   <LegalFooter />                         → tous les liens
 *   <LegalFooter only={["terms","privacy"]} /> → certains seulement
 */
export default function LegalFooter({ only, style }) {
  const links = only ? LEGAL_LINKS.filter((l) => only.includes(l.key)) : LEGAL_LINKS;
  return (
    <nav className="lg-links" style={{ justifyContent: "center", borderTop: 0, marginTop: 16, ...style }} aria-label="Informations légales">
      {links.map((l) => (
        <Link key={l.key} to={l.path}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
