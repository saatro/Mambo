import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { doc, getDoc, updateDoc, onSnapshot } from "firebase/firestore";
import { updateProfile } from "firebase/auth";
import { auth, db } from "../firebase";
import { toast } from "react-toastify";
import {
  User, Phone, MapPin, Check, ChevronLeft, ShieldCheck, Wallet, ArrowRight, Lock
} from "lucide-react";
import ClientFooter from "../components/ClientFooter";
import "./ProfilClient.css";

export default function ProfilClient() {
  const navigate = useNavigate();
  const [userData, setUserData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clientSolde, setClientSolde] = useState(0);

  // Valeurs enregistrées (référence) et valeurs en cours de saisie
  const [saved, setSaved] = useState({ nomComplet: "", adresse: "" });
  const [form, setForm] = useState({ nomComplet: "", adresse: "" });

  // Écoute en temps réel du solde client
  useEffect(() => {
    const user = auth.currentUser;
    if (!user) return;
    const unsubscribeSolde = onSnapshot(
      doc(db, "users", user.uid),
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          setClientSolde(Number(data.solde || data.jetons || 0));
        }
      },
      () => {}
    );
    return () => unsubscribeSolde();
  }, []);

  useEffect(() => {
    const loadUserData = async () => {
      try {
        const user = auth.currentUser;
        if (!user) {
          navigate("/acces");
          return;
        }
        const userDoc = await getDoc(doc(db, "users", user.uid));
        if (userDoc.exists()) {
          const data = userDoc.data();
          const initial = {
            nomComplet: data.nomComplet || data.nom || "",
            adresse: data.adresse || "",
          };
          setUserData(data);
          setSaved(initial);
          setForm(initial);
        }
        setLoading(false);
      } catch (error) {
        console.error("Erreur chargement profil:", error);
        toast.error("Erreur lors du chargement du profil");
        setLoading(false);
      }
    };
    loadUserData();
  }, [navigate]);

  const nameClean = form.nomComplet.trim().toUpperCase();
  const addressClean = form.adresse.trim();
  const dirty = useMemo(
    () => nameClean !== saved.nomComplet.trim().toUpperCase() || addressClean !== saved.adresse.trim(),
    [nameClean, addressClean, saved]
  );

  const handleSave = async () => {
    if (!dirty || saving) return;
    if (nameClean.length < 3) {
      toast.error("Veuillez saisir votre nom et prénoms.");
      return;
    }
    const user = auth.currentUser;
    if (!user) {
      navigate("/acces");
      return;
    }
    try {
      setSaving(true);
      // Le téléphone n'est volontairement pas modifiable ici : il identifie le compte (connexion).
      await updateDoc(doc(db, "users", user.uid), {
        nomComplet: nameClean,
        adresse: addressClean,
      });
      try {
        await updateProfile(user, { displayName: nameClean });
      } catch (e) {
        console.warn("displayName non mis à jour :", e.message);
      }
      const next = { nomComplet: nameClean, adresse: addressClean };
      setSaved(next);
      setForm(next);
      setUserData((prev) => ({ ...(prev || {}), ...next }));
      toast.success("Profil mis à jour");
    } catch (error) {
      console.error("Erreur sauvegarde:", error);
      toast.error(
        error?.code === "permission-denied"
          ? "Modification refusée par le serveur. Réessayez après reconnexion."
          : "Erreur lors de la sauvegarde"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => setForm(saved);

  if (loading) {
    return (
      <div className="profil-loading">
        <div className="spinner-large"></div>
        <p>Chargement du profil...</p>
      </div>
    );
  }

  const phoneVerified = userData?.phoneVerified === true;
  const addressRows = Math.min(5, Math.max(2, Math.ceil(form.adresse.length / 30)));

  return (
    <div className="profil-client-page">
      {/* HEADER */}
      <div className="profil-header">
        <button className="ur-back" onClick={() => navigate(-1)}>
                <ChevronLeft size={20} />
              </button>
        <h1>Mon Profil</h1>
        {dirty ? (
          <button
            onClick={handleSave}
            className="save-btn-header"
            aria-label="Enregistrer"
            type="button"
            disabled={saving}
          >
            {saving ? <span className="spinner-small"></span> : <Check size={18} />}
          </button>
        ) : (
          <span className="header-spacer" aria-hidden="true"></span>
        )}
      </div>

      <div className="profil-scroll-zone">
        {/* IDENTITÉ */}
        <div className="profile-avatar-card">
          <div className="avatar-wrapper">
            <div className="avatar">
              {userData?.photoProfileURL ? (
                <img src={userData.photoProfileURL} alt="Profil" />
              ) : (
                <User size={30} />
              )}
            </div>
          </div>
          <div className="profile-info-text">
            <h2 className="profile-name">{saved.nomComplet || "Client Mambo"}</h2>
            <div className={`profile-badge${phoneVerified ? "" : " is-neutral"}`}>
              <ShieldCheck size={14} />
              <span>{phoneVerified ? "Numéro vérifié" : "Compte client"}</span>
            </div>
          </div>
        </div>

        {/* SOLDE */}
        <div
          className="profil-solde-card"
          role="button"
          tabIndex={0}
          onClick={() => navigate("/upload-recu")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              navigate("/upload-recu");
            }
          }}
        >
          <div className="solde-left">
            <div className="solde-icon-box">
              <Wallet size={20} />
            </div>
            <div>
              <span className="solde-title">Solde disponible</span>
              <div className="solde-amount">{clientSolde.toLocaleString()} F</div>
            </div>
          </div>
          <button className="solde-recharge-action" type="button">
            <span>Recharger</span>
            <ArrowRight size={14} />
          </button>
        </div>

        {/* INFORMATIONS : toujours modifiables, aucun mode « édition » à activer */}
        <div className="glass-card">
          <div className="field">
            <label htmlFor="pc-nom">Nom et prénoms</label>
            <div className="field-box">
              <User size={16} className="field-icon" />
              <input
                id="pc-nom"
                type="text"
                value={form.nomComplet}
                onChange={(e) => setForm({ ...form, nomComplet: e.target.value.toUpperCase() })}
                placeholder="VOTRE NOM COMPLET"
                autoComplete="name"
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="pc-tel">Téléphone WhatsApp</label>
            <div className="field-box is-locked">
              <Phone size={16} className="field-icon" />
              <input id="pc-tel" type="tel" value={userData?.telephone || ""} readOnly tabIndex={-1} />
              <Lock size={14} className="field-lock" aria-label="Non modifiable" />
            </div>
          </div>

          <div className="field">
            <label htmlFor="pc-adresse">Adresse de livraison principale</label>
            <div className="field-box is-area">
              <MapPin size={16} className="field-icon" />
              <textarea
                id="pc-adresse"
                rows={addressRows}
                value={form.adresse}
                onChange={(e) => setForm({ ...form, adresse: e.target.value })}
                placeholder="Quartier, rue, repère (ex : Cocody, près de la pharmacie…)"
                autoComplete="street-address"
              />
            </div>
          </div>
        </div>

        {dirty && (
          <div className="save-row">
            <button type="button" className="btn-ghost" onClick={handleCancel} disabled={saving}>
              Annuler
            </button>
            <button type="button" className="btn-sticky" onClick={handleSave} disabled={saving}>
              {saving ? (
                <>
                  <div className="spinner-small"></div>
                  <span>Enregistrement...</span>
                </>
              ) : (
                <span>Enregistrer</span>
              )}
            </button>
          </div>
        )}
      </div>

      <ClientFooter />
    </div>
  );
}