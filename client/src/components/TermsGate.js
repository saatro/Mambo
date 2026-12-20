import React, { useState } from "react";
import { doc, updateDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "../firebase";
import ConsentCheckbox from "./ConsentCheckbox";
import { TERMS_VERSION } from "../legal/legalConfig";
import "../pages/LegalPages.css";

/**
 * Fenêtre qui demande aux utilisateurs DÉJÀ inscrits d'accepter les CGU (ou leur nouvelle version).
 * À monter dans chaque Home, à côté de <PhoneVerifyGate /> :
 *     <TermsGate userData={userData} />
 * Elle ne s'affiche que si userData est chargé et que userData.termsVersion !== TERMS_VERSION.
 */
export default function TermsGate({ userData }) {
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const uid = auth.currentUser?.uid;
  const needed = !!userData && !!uid && !done && userData.termsVersion !== TERMS_VERSION;
  if (!needed) return null;

  const role = String(userData.role || "").toLowerCase();
  const consentRole = role.startsWith("livreur") || role === "coursier" ? "livreur" : role === "vendeur" ? "vendeur" : "client";

  const submit = async () => {
    if (!accepted || busy) return;
    setBusy(true);
    setError("");
    try {
      await updateDoc(doc(db, "users", uid), {
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: serverTimestamp(),
      });
      setDone(true);
    } catch (e) {
      console.error("TermsGate :", e);
      setError("Impossible d'enregistrer votre acceptation. Vérifiez votre connexion et réessayez.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lg-gate-overlay" role="dialog" aria-modal="true" aria-labelledby="lg-gate-title">
      <div className="lg-gate-card">
        <h3 id="lg-gate-title">Conditions d&apos;utilisation</h3>
        <p>
          Nous avons mis en place nos Conditions d&apos;utilisation et notre Politique de confidentialité. Pour continuer
          à utiliser Mambo, merci de les lire et de les accepter.
        </p>
        <ConsentCheckbox checked={accepted} onChange={setAccepted} role={consentRole} id="gate-accept-terms" />
        {error && <p className="lg-gate-error">{error}</p>}
        <button type="button" className="lg-gate-btn" disabled={!accepted || busy} onClick={submit}>
          {busy ? "Enregistrement..." : "Continuer"}
        </button>
        <button type="button" className="lg-gate-logout" onClick={() => auth.signOut()}>
          Me déconnecter
        </button>
      </div>
    </div>
  );
}
