import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import {
  ShieldCheck,
  ExternalLink,
  Loader2,
  ArrowLeft,
  Wallet,
  Zap,
} from "lucide-react";
import { auth, db } from "../firebase";

const API_BASE = process.env.REACT_APP_API_URL || "https://mambo-livraison-service-web.onrender.com";

/**
 * Construit une URL Wave marchand à partir d'un numéro ou d'un lien déjà stocké.
 * - Si l'utilisateur a déjà un lien complet (https://pay.wave.com/...) → on l'utilise
 * - Sinon on ouvre le deep-link / page Wave avec le numéro marchand
 */
function buildWaveMerchantUrl(waveRaw) {
  if (!waveRaw) return null;
  const s = String(waveRaw).trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (/^wave:/i.test(s)) return s;

  let digits = s.replace(/[^0-9]/g, "");
  if (digits.startsWith("225") && digits.length >= 12) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);

  return `https://pay.wave.com/m/${digits}`;
}

export default function PayerCommission() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [paymentMode, setPaymentMode] = useState("geniuspay"); // 'geniuspay' | 'wave'
  const [isPaying, setIsPaying] = useState(false);
  const [payMessage, setPayMessage] = useState(null);
  const [info, setInfo] = useState({
    clientName: "",
    clientPhone: "",
    coursierName: "",
    waveUrl: null,
    waveDisplay: "",
    orderId: null,
    amount: 500,
  });

  const orderId = params.get("orderId") || params.get("order") || "";
  const courseId = params.get("courseId") || params.get("course") || "";
  const waveParam = params.get("wave") || params.get("m") || "";

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError("");
      try {
        let waveRaw = waveParam || "";
        let coursierName = "Coursier Mambo";
        let clientName = "";
        let clientPhone = "";
        let resolvedOrderId = orderId || null;
        let amount = 500;

        // 1) Via order
        if (orderId) {
          const orderSnap = await getDoc(doc(db, "orders", orderId));
          if (orderSnap.exists()) {
            const od = orderSnap.data();
            clientName = od.clientName || od.nomClient || "";
            clientPhone =
              od.telephoneClient || od.clientPhone || od.phone || od.telephone || "";
            resolvedOrderId = orderSnap.id;
            amount = Number(od.commissionAmount || od.commission || 500) || 500;
            if (od.coursierId) {
              const cSnap = await getDoc(doc(db, "users", od.coursierId));
              if (cSnap.exists()) {
                const cd = cSnap.data();
                coursierName =
                  cd.nomComplet || cd.nom || cd.prenom || cd.displayName || coursierName;
                waveRaw =
                  waveRaw ||
                  cd.waveMerchantUrl ||
                  cd.waveMerchant ||
                  cd.waveLink ||
                  cd.telephone ||
                  cd.phone ||
                  "";
              }
            }
          }
        }

        // 2) Via course
        if (courseId) {
          const courseSnap = await getDoc(doc(db, "courses", courseId));
          if (courseSnap.exists()) {
            const c = courseSnap.data();
            if (!resolvedOrderId) resolvedOrderId = c.orderId || c.linkedOrderId || null;
            clientName = clientName || c.thirdPartyName || c.clientName || "";
            clientPhone = clientPhone || c.clientPhone || c.telephone || c.phone || "";
            amount = Number(c.commissionAmount || c.commission || amount) || amount;
            const coursierUid = c.assignedCoursierId || c.coursierId;
            if (coursierUid) {
              const cSnap = await getDoc(doc(db, "users", coursierUid));
              if (cSnap.exists()) {
                const cd = cSnap.data();
                coursierName = cd.nomComplet || cd.nom || cd.prenom || coursierName;
                waveRaw =
                  waveRaw ||
                  cd.waveMerchantUrl ||
                  cd.waveMerchant ||
                  cd.waveLink ||
                  cd.telephone ||
                  cd.phone ||
                  "";
              }
            }
          }
        }

        // Téléphone client depuis le profil connecté si manquant
        if (!clientPhone && auth.currentUser) {
          try {
            const uSnap = await getDoc(doc(db, "users", auth.currentUser.uid));
            if (uSnap.exists()) {
              const ud = uSnap.data();
              clientPhone = ud.telephone || ud.phone || auth.currentUser.phoneNumber || "";
              clientName =
                clientName ||
                ud.nomComplet ||
                ud.displayName ||
                auth.currentUser.displayName ||
                "";
            }
          } catch (_) {
            /* ignore */
          }
        }

        const waveUrl = buildWaveMerchantUrl(waveRaw);
        let waveDisplay = waveRaw
          ? String(waveRaw).replace(/[^0-9+]/g, "") || "Lien marchand Wave"
          : "";
        if (waveRaw && /^https?:\/\//i.test(waveRaw)) waveDisplay = "Lien marchand Wave";

        // Pour GeniusPay, on n'exige pas Wave du coursier
        if (!waveRaw && paymentMode === "wave") {
          if (!cancelled) {
            setError(
              "Impossible de trouver le numéro Wave du coursier. Utilisez GeniusPay ou contactez l'assistance WhatsApp."
            );
            setLoading(false);
          }
          // On charge quand même les infos pour proposer GeniusPay
        }

        if (!cancelled) {
          setInfo({
            clientName,
            clientPhone,
            coursierName,
            waveUrl,
            waveDisplay,
            orderId: resolvedOrderId,
            amount,
          });
          setLoading(false);
        }
      } catch (e) {
        console.error(e);
        if (!cancelled) {
          setError("Erreur de chargement. Réessayez ou contactez l'assistance.");
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [orderId, courseId, waveParam, paymentMode]);

  // Écoute validation commission (webhook GeniusPay)
  useEffect(() => {
    if (!info.orderId) return;

    const unsub = onSnapshot(doc(db, "orders", info.orderId), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      if (
        d.commissionPaymentStatus === "payment_validated" ||
        d.commissionPaid === true ||
        d.paymentMethod === "geniuspay_commission"
      ) {
        setIsPaying(false);
        setPayMessage({
          type: "success",
          text: "✅ Commission validée automatiquement ! Redirection…",
        });
        setTimeout(() => navigate(-1), 1800);
      }
    });

    return () => unsub();
  }, [info.orderId, navigate]);

  const assistanceWa = useMemo(() => {
    const phone = "2250778073456";
    const text = info.orderId
      ? `Bonjour Mambo Assistance, voici mon reçu Wave pour la commission de la commande ${info.orderId}.`
      : `Bonjour Mambo Assistance, voici mon reçu Wave pour la commission coursier.`;
    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  }, [info.orderId]);

  const openWave = () => {
    if (!info.waveUrl) return;
    window.location.href = info.waveUrl;
  };

  const launchGeniusPay = async () => {
    if (!info.orderId) {
      setPayMessage({
        type: "error",
        text: "Commande introuvable. Ouvrez cette page depuis une commande valide.",
      });
      return;
    }
    if (!auth.currentUser) {
      setPayMessage({ type: "error", text: "Connectez-vous pour payer avec GeniusPay." });
      return;
    }

    setIsPaying(true);
    setPayMessage({ type: "loading", text: "Génération du lien GeniusPay…" });

    try {
      const token = await auth.currentUser.getIdToken();
      const phone =
        info.clientPhone ||
        auth.currentUser.phoneNumber ||
        "";

      if (!phone) {
        throw new Error("Numéro de téléphone manquant pour GeniusPay.");
      }

      const res = await fetch(`${API_BASE}/api/payment/geniuspay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amount: Number(info.amount),
          customerPhone: String(phone).replace(/\s/g, ""),
          customerName: info.clientName || "Client Mambo",
          orderId: info.orderId,
          paymentType: "commission",
          userId: auth.currentUser.uid,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Impossible de générer le lien GeniusPay.");
      }
      if (!data.paymentUrl) throw new Error("Lien GeniusPay manquant.");

      window.open(data.paymentUrl, "_blank", "noopener,noreferrer");
      setPayMessage({
        type: "info",
        text: "Lien GeniusPay ouvert. Finalisez le paiement — validation automatique dès confirmation.",
      });
    } catch (err) {
      console.error(err);
      setPayMessage({ type: "error", text: err.message || "Erreur GeniusPay." });
      setIsPaying(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-3 bg-slate-50">
        <Loader2 className="w-10 h-10 text-emerald-600 animate-spin" />
        <p className="text-sm font-bold text-slate-500">Chargement…</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center min-h-screen px-4 py-8 bg-gradient-to-b from-slate-50 to-white">
      <div className="w-full max-w-md">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 mb-6 text-sm font-bold text-slate-500"
        >
          <ArrowLeft size={18} /> Retour
        </button>

        <div className="p-6 bg-white border shadow-xl rounded-3xl border-slate-100">
          <div className="flex items-center gap-3 mb-4">
            <div className="flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-50">
              <ShieldCheck className="text-emerald-600" size={26} />
            </div>
            <div>
              <h1 className="text-lg font-black text-slate-900">Payer la commission</h1>
              <p className="text-xs font-bold tracking-wider uppercase text-slate-400">
                Coursier : {info.coursierName}
              </p>
            </div>
          </div>

          {error && paymentMode === "wave" ? (
            <div className="p-4 mb-4 text-sm font-bold border rounded-2xl bg-rose-50 border-rose-100 text-rose-700">
              {error}
            </div>
          ) : null}

          <>
            <div className="p-4 mb-5 text-center border rounded-2xl bg-slate-50 border-slate-100">
              <p className="text-[11px] font-black uppercase text-slate-400 mb-1">Montant</p>
              <p className="text-3xl font-black text-emerald-600">{info.amount} F CFA</p>
              {paymentMode === "wave" && info.waveDisplay && (
                <p className="mt-2 text-xs font-semibold text-slate-500">
                  Wave marchand : {info.waveDisplay}
                </p>
              )}
            </div>

            {/* Sélecteur GeniusPay / Wave */}
            <div className="flex gap-2 mb-4">
              <button
                type="button"
                onClick={() => {
                  setPaymentMode("geniuspay");
                  setError("");
                }}
                className={`flex-1 py-2.5 rounded-xl text-[11px] font-black uppercase transition border-2 ${
                  paymentMode === "geniuspay"
                    ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-slate-50 text-slate-500"
                }`}
              >
                GeniusPay (auto)
              </button>
              <button
                type="button"
                onClick={() => setPaymentMode("wave")}
                className={`flex-1 py-2.5 rounded-xl text-[11px] font-black uppercase transition border-2 ${
                  paymentMode === "wave"
                    ? "border-sky-500 bg-sky-50 text-sky-700"
                    : "border-slate-200 bg-slate-50 text-slate-500"
                }`}
              >
                Wave (reçu)
              </button>
            </div>

            {payMessage && (
              <div
                className={`p-3 mb-3 text-xs font-semibold rounded-2xl border ${
                  payMessage.type === "error"
                    ? "bg-red-50 border-red-100 text-red-700"
                    : payMessage.type === "success"
                      ? "bg-emerald-50 border-emerald-100 text-emerald-700"
                      : "bg-sky-50 border-sky-100 text-sky-700"
                }`}
              >
                {payMessage.text}
              </div>
            )}

            {paymentMode === "geniuspay" ? (
              <>
                <ol className="mb-6 space-y-2 text-sm list-decimal list-inside text-slate-600">
                  <li>Appuyez pour ouvrir GeniusPay</li>
                  <li>Validez le paiement de {info.amount} F</li>
                  <li>Validation automatique — pas besoin d&apos;envoyer de reçu</li>
                </ol>

                <button
                  onClick={launchGeniusPay}
                  disabled={isPaying || !info.orderId}
                  className="w-full py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black text-sm uppercase shadow-lg shadow-emerald-900/20 flex items-center justify-center gap-2 active:scale-[0.98] transition"
                >
                  {isPaying ? (
                    <>
                      <Loader2 size={20} className="animate-spin" />
                      Ouverture GeniusPay…
                    </>
                  ) : (
                    <>
                      <Zap size={20} />
                      Payer {info.amount} F avec GeniusPay
                      <ExternalLink size={16} />
                    </>
                  )}
                </button>
              </>
            ) : (
              <>
                <ol className="mb-6 space-y-2 text-sm list-decimal list-inside text-slate-600">
                  <li>Appuyez sur le bouton ci-dessous pour ouvrir Wave</li>
                  <li>Validez le paiement de {info.amount} F</li>
                  <li>Envoyez le reçu complet à l&apos;assistance WhatsApp</li>
                </ol>

                <button
                  onClick={openWave}
                  disabled={!info.waveUrl}
                  className="w-full py-4 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white font-black text-sm uppercase shadow-lg shadow-sky-900/20 flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
                >
                  <Wallet size={20} />
                  Ouvrir Wave &amp; payer {info.amount} F
                  <ExternalLink size={16} />
                </button>

                <a
                  href={assistanceWa}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 w-full py-3.5 rounded-2xl bg-slate-900 text-white font-black text-xs uppercase flex items-center justify-center gap-2 active:scale-[0.98] transition"
                >
                  Envoyer mon reçu à l&apos;assistance
                </a>
              </>
            )}
          </>
        </div>

        <p className="mt-6 text-center text-[11px] text-slate-400 font-medium px-4">
          {paymentMode === "geniuspay"
            ? "Après confirmation GeniusPay, le coursier pourra remettre le colis au livreur."
            : "Après validation du reçu par notre IA, le coursier pourra remettre le colis au livreur."}
        </p>
      </div>
    </div>
  );
}
