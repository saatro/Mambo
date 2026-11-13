// src/pages/ProfilLivreur.js
import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { auth, db } from "../firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import {
  doc,
  onSnapshot,
  collection,
  query,
  where,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";
import {
  User,
  Phone,
  ShieldCheck,
  LogOut,
  Package,
  TrendingUp,
  Clock,
  HelpCircle,
  PhoneCall,
  CheckCircle,
  ArrowLeft,
  MessageSquare,
  Loader2,
  ChevronRight,
} from "lucide-react";

import "./ProfilLivreur.css";

const ADMIN_PHONE = "0778073456";
const ASSISTANT_KEY = "livreur_assistant_validated";

export default function ProfileLivreur() {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    livraisonsEffectuees: 0,
    gainTotal: 0,
    enCours: 0,
  });
  const [showAssistanceModal, setShowAssistanceModal] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    let unsubUser = () => {};
    let unsubCourses = () => {};

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      if (!currentUser) {
        setLoading(false);
        navigate("/login-livreur");
        return;
      }

      unsubUser = onSnapshot(doc(db, "users", currentUser.uid), (snap) => {
        if (snap.exists()) {
          setProfile({ id: currentUser.uid, ...snap.data() });
        }
        setLoading(false);
      });

      const map = new Map();
      const apply = () => {
        let completed = 0;
        let pending = 0;
        let gains = 0;
        map.forEach((c) => {
          const st = String(c.status || "").toLowerCase();
          if (st === "completed") {
            completed += 1;
            gains += Number(
              c.price || c.proposedPrice || c.finalPrice || c.tarif || 0
            );
          } else if (
            [
              "accepted",
              "arrived_at_pickup",
              "ready_for_pickup",
              "in_transit",
              "arrived_at_client",
            ].includes(st)
          ) {
            pending += 1;
          }
        });
        setStats({
          livraisonsEffectuees: completed,
          gainTotal: gains,
          enCours: pending,
        });
      };

      const q1 = query(
        collection(db, "courses"),
        where("driverId", "==", currentUser.uid)
      );
      const q2 = query(
        collection(db, "courses"),
        where("livreurId", "==", currentUser.uid)
      );

      const u1 = onSnapshot(q1, (snap) => {
        snap.docs.forEach((d) => map.set(d.id, d.data()));
        apply();
      });
      const u2 = onSnapshot(q2, (snap) => {
        snap.docs.forEach((d) => map.set(d.id, d.data()));
        apply();
      });
      unsubCourses = () => {
        u1();
        u2();
      };
    });

    return () => {
      unsubAuth();
      unsubUser();
      unsubCourses();
    };
  }, [navigate]);

  const handleLogout = async () => {
    await signOut(auth);
    navigate("/login-livreur");
  };

  const handleRegisterAssistant = async () => {
    const text = encodeURIComponent(
      "Bonjour Mambo, je valide mon canal WhatsApp livreur pour les reçus Wave."
    );
    window.open(`https://wa.me/225${ADMIN_PHONE}?text=${text}`, "_blank");
    localStorage.setItem(ASSISTANT_KEY, "true");
    try {
      if (profile?.id) {
        await updateDoc(doc(db, "users", profile.id), {
          contactSaved: true,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (_) {}
    setShowAssistanceModal(false);
  };

  if (loading) {
    return (
      <div className="livreur-loading-screen">
        <Loader2 className="livreur-spinner" size={40} />
      </div>
    );
  }

  const displayName =
    profile?.nomComplet ||
    profile?.prenom ||
    profile?.nom ||
    "Livreur Partenaire";
  const phone = profile?.telephone || profile?.phone || "—";
  const zone = profile?.sectorZone || profile?.zone || "";
  const solde = Number(profile?.solde || 0);
  const photo = profile?.photoProfileURL || profile?.photoURL;

  return (
    <div className="livreur-profile-root">
      {/* HEADER COHÉRENT AVEC LA PLATEFORME */}
      <div className="livreur-profile-header">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="livreur-back-btn"
        >
          <ArrowLeft size={18} /> Retour
        </button>
        <h2>MON PROFIL LIVREUR</h2>
        <p>Espace personnel et statistiques</p>
      </div>

      <div className="livreur-profile-content">
        {/* CARTE D'IDENTITÉ DU LIVREUR */}
        <div className="livreur-id-card">
          <div className="livreur-id-main">
            <div className="livreur-avatar-wrapper">
              {photo ? (
                <img src={photo} alt={displayName} className="livreur-avatar-img" />
              ) : (
                <User size={36} />
              )}
            </div>

            <div className="livreur-info-text">
              <h1>{displayName}</h1>
              <p className="livreur-phone">
                <Phone size={14} /> {phone}
              </p>
              {zone && (
                <span className="livreur-zone-tag">
                  Zone : {zone}
                </span>
              )}
              <div className="livreur-status-badge">
                <ShieldCheck size={14} />{" "}
                {profile?.isCertified ? "Certifié Partenaire" : "Compte Actif"}
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="livreur-logout-btn"
            >
              <LogOut size={16} /> Déconnexion
            </button>
          </div>

          <div className="livreur-solde-banner">
            <span>Solde actuel du compte :</span>
            <strong>{solde.toLocaleString()} F CFA</strong>
          </div>
        </div>

        {/* STATISTIQUES DES COURSES */}
        <div className="livreur-stats-grid">
          <div className="livreur-stat-card">
            <div className="livreur-stat-icon livreur-stat-icon--blue">
              <Package size={22} />
            </div>
            <div>
              <p className="livreur-stat-label">Effectuées</p>
              <p className="livreur-stat-value">{stats.livraisonsEffectuees}</p>
            </div>
          </div>

          <div className="livreur-stat-card">
            <div className="livreur-stat-icon livreur-stat-icon--amber">
              <Clock size={22} />
            </div>
            <div>
              <p className="livreur-stat-label">En cours</p>
              <p className="livreur-stat-value">{stats.enCours}</p>
            </div>
          </div>

          <div className="livreur-stat-card">
            <div className="livreur-stat-icon livreur-stat-icon--green">
              <TrendingUp size={22} />
            </div>
            <div>
              <p className="livreur-stat-label">Gains Totaux</p>
              <p className="livreur-stat-value">{stats.gainTotal.toLocaleString()} F</p>
            </div>
          </div>
        </div>

        {/* BANNIÈRE ASSISTANCE WAVE */}
        <div className="livreur-assistance-banner">
          <div className="livreur-assistance-info">
            <h2>
              <CheckCircle size={20} /> Validation reçus Wave
            </h2>
            <p>
              Enregistrez le contact assistant pour lier votre WhatsApp au bot (recharges automatiques et Pass Gratuit).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAssistanceModal(true)}
            className="livreur-assistance-cta"
          >
            Enregistrer l&apos;assistance
          </button>
        </div>

        {/* NAVIGATION LIENS SECONDAIRES */}
        <button
          type="button"
          onClick={() => navigate("/historique-gains")}
          className="livreur-nav-link-card"
        >
          <span>Historique détaillé des gains</span>
          <ChevronRight size={18} />
        </button>
      </div>

      {/* MODALE ASSISTANCE WHATSAPP */}
      {showAssistanceModal && (
        <div className="livreur-modal-overlay">
          <div className="livreur-modal-card">
            <div className="livreur-modal-header">
              <h3>
                <HelpCircle size={20} /> Contact assistant Mambo
              </h3>
            </div>
            <p className="livreur-modal-desc">
              Ouvrez WhatsApp, envoyez un message à l&apos;assistance, puis partagez vos reçus Wave complets pour validation instantanée.
            </p>
            <ol className="livreur-steps-list">
              <li>
                <span className="livreur-step-num">1</span>
                <span>
                  Numéro support : <strong>+225 {ADMIN_PHONE}</strong>
                </span>
              </li>
              <li>
                <span className="livreur-step-num">2</span>
                <span>Effectuez votre paiement sur Wave et transmettez le reçu.</span>
              </li>
            </ol>
            <div className="livreur-modal-actions">
              <button
                type="button"
                onClick={handleRegisterAssistant}
                className="livreur-btn-whatsapp"
              >
                <MessageSquare size={16} /> Ouvrir WhatsApp assistant
              </button>
              <a
                href={`tel:+225${ADMIN_PHONE}`}
                className="livreur-btn-call"
              >
                <PhoneCall size={16} /> Appeler directement
              </a>
              <button
                type="button"
                onClick={() => setShowAssistanceModal(false)}
                className="livreur-btn-close"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}