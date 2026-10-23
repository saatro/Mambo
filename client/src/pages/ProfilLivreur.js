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
} from "lucide-react";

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

      // Stats depuis courses (pas livraisons)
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
      <div className="flex items-center justify-center min-h-screen bg-gray-50">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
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
    <div className="w-full min-h-screen pb-12 overflow-y-auto bg-gray-100">
      <div className="relative flex-shrink-0 w-full h-32 px-4 pt-4 bg-blue-600">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-blue-600 bg-white/90 rounded-xl shadow-sm"
        >
          <ArrowLeft className="w-4 h-4" /> Retour
        </button>
      </div>

      <div className="max-w-4xl px-4 mx-auto -mt-16">
        <div className="relative p-6 mb-6 bg-white shadow-sm rounded-2xl">
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <div className="flex items-center justify-center w-20 h-20 overflow-hidden text-blue-600 bg-blue-100 border-4 border-white rounded-full shadow-md">
              {photo ? (
                <img src={photo} alt="" className="object-cover w-full h-full" />
              ) : (
                <User className="w-10 h-10" />
              )}
            </div>

            <div className="flex-1 text-center sm:text-left">
              <h1 className="text-xl font-bold text-gray-900">{displayName}</h1>
              <p className="flex items-center justify-center gap-1 mt-1 text-sm text-gray-500 sm:justify-start">
                <Phone className="w-4 h-4" /> {phone}
              </p>
              {zone && (
                <p className="mt-1 text-xs font-bold uppercase text-slate-400">
                  Zone : {zone}
                </p>
              )}
              <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800">
                <ShieldCheck className="w-3.5 h-3.5" />{" "}
                {profile?.isCertified ? "Certifié" : "Compte actif"}
              </div>
              <p className="mt-2 text-sm font-black text-emerald-700">
                Solde : {solde.toLocaleString()} F
              </p>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-600 border border-red-200 hover:bg-red-50 rounded-xl"
            >
              <LogOut className="w-4 h-4" /> Déconnexion
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 mb-6 md:grid-cols-3">
          <div className="flex items-center gap-4 p-5 bg-white border border-gray-100 shadow-sm rounded-2xl">
            <div className="p-3 text-blue-600 bg-blue-50 rounded-xl">
              <Package className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase">
                Effectuées
              </p>
              <p className="text-2xl font-bold text-gray-900">
                {stats.livraisonsEffectuees}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-4 p-5 bg-white border border-gray-100 shadow-sm rounded-2xl">
            <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase">
                En cours
              </p>
              <p className="text-2xl font-bold text-gray-900">{stats.enCours}</p>
            </div>
          </div>
          <div className="flex items-center gap-4 p-5 bg-white border border-gray-100 shadow-sm rounded-2xl">
            <div className="p-3 text-green-600 bg-green-50 rounded-xl">
              <TrendingUp className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase">
                Gains
              </p>
              <p className="text-2xl font-bold text-gray-900">
                {stats.gainTotal.toLocaleString()} F
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 mb-6 text-white shadow-md bg-gradient-to-r from-cyan-500 to-blue-600 rounded-2xl">
          <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <CheckCircle className="w-5 h-5" /> Validation reçus Wave
              </h2>
              <p className="max-w-xl mt-1 text-sm opacity-90">
                Enregistrez le contact assistant pour lier WhatsApp au bot
                (recharges, Pass Gratuit).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAssistanceModal(true)}
              className="whitespace-nowrap px-5 py-2.5 bg-white text-blue-600 font-semibold rounded-xl text-sm shadow-sm"
            >
              Enregistrer l&apos;assistance
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate("/historique-gains")}
          className="w-full p-4 mb-3 font-bold text-left bg-white border rounded-2xl border-slate-100"
        >
          Voir l&apos;historique des gains →
        </button>
      </div>

      {showAssistanceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="relative w-full max-w-md p-6 bg-white shadow-xl rounded-2xl">
            <h3 className="flex items-center gap-2 mb-2 text-lg font-bold text-gray-900">
              <HelpCircle className="w-5 h-5 text-blue-600" />
              Contact assistant Mambo
            </h3>
            <p className="mb-4 text-sm text-gray-600">
              Ouvrez WhatsApp, envoyez un message à l&apos;assistance, puis
              partagez vos reçus Wave complets pour validation automatique.
            </p>
            <ol className="mb-6 space-y-3 text-sm text-gray-700">
              <li className="flex items-start gap-2">
                <span className="flex items-center justify-center flex-shrink-0 w-6 h-6 text-xs font-bold text-blue-600 bg-blue-100 rounded-full">
                  1
                </span>
                <span>
                  Contact : <strong>+225 {ADMIN_PHONE}</strong>
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="flex items-center justify-center flex-shrink-0 w-6 h-6 text-xs font-bold text-blue-600 bg-blue-100 rounded-full">
                  2
                </span>
                <span>Payez sur Wave puis partagez le reçu complet.</span>
              </li>
            </ol>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={handleRegisterAssistant}
                className="flex items-center justify-center w-full gap-2 py-2.5 text-sm font-medium text-white bg-green-500 rounded-xl"
              >
                <MessageSquare className="w-4 h-4" /> Ouvrir WhatsApp assistant
              </button>
              <a
                href={`tel:+225${ADMIN_PHONE}`}
                className="flex items-center justify-center w-full gap-2 py-2 text-sm font-medium text-blue-600 border border-blue-100 bg-gray-50 rounded-xl"
              >
                <PhoneCall className="w-4 h-4" /> Appeler
              </a>
              <button
                type="button"
                onClick={() => setShowAssistanceModal(false)}
                className="w-full py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-xl"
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
