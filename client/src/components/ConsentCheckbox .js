import React from "react";
import { Link } from "react-router-dom";
import "../pages/LegalPages.css";

/**
 * Case d'acceptation des CGU + Politique de confidentialité.
 * <ConsentCheckbox checked={acceptTerms} onChange={setAcceptTerms} role="livreur" />
 * role : "client" | "livreur" | "vendeur"  (ajoute un lien vers les conditions spécifiques)
 */
export default function ConsentCheckbox({ checked, onChange, role = "client", id = "accept-terms" }) {
  return (
    <div className="lg-consent">
      <input id={id} type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>
        J&apos;ai lu et j&apos;accepte les{" "}
        <Link to="/cgu" target="_blank" rel="noopener noreferrer">
          Conditions d&apos;utilisation
        </Link>
        {role === "livreur" && (
          <>
            , les{" "}
            <Link to="/conditions-livreur" target="_blank" rel="noopener noreferrer">
              Conditions Livreurs
            </Link>
          </>
        )}
        {role === "vendeur" && (
          <>
            , les{" "}
            <Link to="/conditions-vendeur" target="_blank" rel="noopener noreferrer">
              Conditions Vendeurs
            </Link>
          </>
        )}{" "}
        et la{" "}
        <Link to="/confidentialite" target="_blank" rel="noopener noreferrer">
          Politique de confidentialité
        </Link>
        , y compris l&apos;usage de ma position et de mes documents pour le service.
      </label>
    </div>
  );
}
