import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { doc, getDoc, collection, query, where, getDocs, limit, onSnapshot } from "firebase/firestore";
import {
  ShieldCheck,
  ExternalLink,
  Loader2,
  ArrowLeft,
  Wallet,
  ShoppingBag,
  Truck,
  Package,
  AlertTriangle,
  QrCode,
  Zap,
} from "lucide-react";
import { auth, db } from "../firebase";

const ASSISTANCE_PHONE = "2250778073456";
const API_BASE = process.env.REACT_APP_API_URL || "https://mambo-livraison-service-web.onrender.com";

function normalizeWaveValue(val) {
  if (!val) return "";
  return String(val).trim();
}

function isImageUrl(val) {
  if (!val) return false;
  const s = String(val).toLowerCase();
  return (
    s.endsWith(".png") ||
    s.endsWith(".jpg") ||
    s.endsWith(".jpeg") ||
    s.endsWith(".webp") ||
    s.includes("cloudinary.com") ||
    s.includes("placehold.co")
  );
}

function buildWaveMerchantUrl(waveRaw) {
  let s = normalizeWaveValue(waveRaw);
  if (!s) return null;

  // Si c'est une image (ex: Cloudinary), ce n'est pas un lien Web clickable
  if (isImageUrl(s)) return null;

  // 1. Si c'est une URL pay.wave.com (avec ou sans paramètres supplémentaires)
  if (s.includes("pay.wave.com/m/")) {
    let cleanUrl = s.startsWith("http") ? s : `https://${s}`;
    return cleanUrl;
  }

  // 2. Si c'est un ID marchand brut (ex: M_ci_fAQd8MgriWne)
  if (s.toLowerCase().startsWith("m_")) {
    return `https://pay.wave.com/m/${s}/c/ci/`;
  }

  return null;
}

export default function PayerVendeur() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showQrModal, setShowQrModal] = useState(false);
  const [paymentMode, setPaymentMode] = useState("geniuspay"); // 'geniuspay' | 'wave'
  const [isPaying, setIsPaying] = useState(false);
  const [payMessage, setPayMessage] = useState(null);
  const [info, setInfo] = useState({
    clientName: "",
    clientPhone: "",
    vendeurName: "",
    waveUrl: null,
    waveDisplay: "",
    waveQrURL: null,
    orderId: null,
    articleName: "",
    articleImage: null,
    articlePrice: 0,
    deliveryPrice: 0,
    totalAmount: 0,
  });

  const orderId = params.get("orderId") || params.get("order") || "";
  const courseId = params.get("courseId") || params.get("course") || "";
  const vendeurIdParam = params.get("vendeurId") || params.get("vendorId") || params.get("sellerId") || "";
  const waveParam = params.get("wave") || "";

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError("");

      try {
        let waveRaw = waveParam || "";
        let waveQrURL = null;
        let vendeurName = "Vendeur Mambo";
        let clientName = "";
        let clientPhone = "";
        let resolvedOrderId = orderId || null;
        let articlePrice = 0;
        let deliveryPrice = 0;
        let articleName = "Article commandé";
        let articleImage = null;
        let vendeurUid = vendeurIdParam || null;

        // 1. Récupération via la commande (orders)
        if (orderId) {
          let orderSnap = await getDoc(doc(db, "orders", orderId));

          if (!orderSnap.exists()) {
            const q = query(collection(db, "orders"), where("orderId", "==", orderId), limit(1));
            const match = await getDocs(q);
            if (!match.empty) orderSnap = match.docs[0];
          }

          if (orderSnap.exists()) {
            const od = orderSnap.data();

            clientName = od.clientName || od.nomClient || clientName;
            clientPhone =
              od.telephoneClient ||
              od.clientPhone ||
              od.phone ||
              od.telephone ||
              clientPhone;
            resolvedOrderId = orderSnap.id;
            articlePrice = Number(od.prixArticle || od.montantArticles || od.amount || od.totalAmount || 0);
            deliveryPrice = Number(od.fraisLivraison || od.deliveryFee || 0);
            vendeurUid =
              vendeurUid ||
              od.vendeurId ||
              od.vendorId ||
              od.sellerId ||
              od.storeId ||
              (Array.isArray(od.vendorIds) ? od.vendorIds[0] : null);

            if (od.items && od.items.length > 0) {
              articleName = od.items.map((i) => i.nom || i.name || i.title).join(", ");
              articleImage = od.items[0]?.image || od.items[0]?.photo || null;
              const itemVendor = od.items.find((i) => i?.vendeurId || i?.vendorId);
              if (itemVendor) {
                vendeurUid = vendeurUid || itemVendor.vendeurId || itemVendor.vendorId;
              }
            } else {
              articleName = od.articleName || od.nomArticle || od.designation || articleName;
              articleImage = od.articleImage || od.photoArticle || null;
            }
          }
        }

        // 2. Récupération via la course (courses)
        if (courseId || resolvedOrderId) {
          const targetCourseId = courseId || resolvedOrderId;
          let courseSnap = await getDoc(doc(db, "courses", targetCourseId));
          if (!courseSnap.exists() && resolvedOrderId) {
            const q = query(
              collection(db, "courses"),
              where("linkedOrderId", "==", resolvedOrderId),
              limit(1)
            );
            const match = await getDocs(q);
            if (!match.empty) courseSnap = match.docs[0];
          }

          if (courseSnap.exists()) {
            const c = courseSnap.data();

            if (!resolvedOrderId) resolvedOrderId = c.orderId || c.linkedOrderId || null;
            clientName = clientName || c.thirdPartyName || c.clientName || "";
            clientPhone = clientPhone || c.clientPhone || c.telephone || c.phone || "";
            deliveryPrice = deliveryPrice || Number(c.price || c.proposedPrice || 0);
            articlePrice = articlePrice || Number(c.prixArticle || c.articlePrice || 0);
            vendeurUid = vendeurUid || c.vendeurId || c.sellerId || c.vendorId || c.storeId;
          }
        }

        // 3. Extraction de l'utilisateur Vendeur
        if (vendeurUid) {
          const vSnap = await getDoc(doc(db, "users", vendeurUid));
          if (vSnap.exists()) {
            const vd = vSnap.data();
            vendeurName = vd.nomComplet || vd.nomBoutique || vd.enseigne || vd.nom || vendeurName;
            waveQrURL = vd.waveQrURL || null;

            // Priorité absolue aux liens nettoyés Marchand de Firestore
            const possibleLink = vd.waveMerchantUrl || vd.waveMerchant || vd.waveLink;
            if (possibleLink && possibleLink.trim() !== "") {
              waveRaw = possibleLink.trim();
            } else if (!waveRaw) {
              waveRaw = vd.telephone || vd.phone || "";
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
              clientName = clientName || ud.nomComplet || ud.displayName || auth.currentUser.displayName || "";
            }
          } catch (_) {
            /* ignore */
          }
        }

        const totalAmount = articlePrice;
        const waveUrl = buildWaveMerchantUrl(waveRaw);
        let waveDisplay = "Compte Wave Marchand";

        if (!cancelled) {
          setInfo({
            clientName,
            clientPhone,
            vendeurName,
            waveUrl,
            waveDisplay,
            waveQrURL,
            orderId: resolvedOrderId,
            articleName,
            articleImage,
            articlePrice,
            deliveryPrice,
            totalAmount,
          });
          setLoading(false);
        }
      } catch (e) {
        if (!cancelled) {
          setError("Erreur de chargement des détails du règlement.");
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [orderId, courseId, vendeurIdParam, waveParam]);

  // Écoute validation automatique (webhook GeniusPay → paye_api_valide)
  useEffect(() => {
    if (!info.orderId) return;

    const unsub = onSnapshot(doc(db, "orders", info.orderId), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      const paid =
        ["paye_api_valide", "paye_ia_valide", "paye", "payment_validated", "en_attente_coursier"].includes(
          d.status
        ) || d.paymentStatus === "payment_validated";
      if (paid) {
        setPayMessage({
          type: "success",
          text: "✅ Paiement validé automatiquement ! Redirection…",
        });
        setIsPaying(false);
        setTimeout(() => navigate(-1), 1800);
      }
    });

    return () => unsub();
  }, [info.orderId, navigate]);

  const launchGeniusPay = async () => {
    if (!info.orderId || !info.totalAmount) {
      setPayMessage({ type: "error", text: "Commande ou montant introuvable." });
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

      const res = await fetch(`${API_BASE}/api/payment/geniuspay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amount: Number(info.totalAmount),
          customerPhone: String(phone).replace(/\s/g, ""),
          customerName: info.clientName || "Client Mambo",
          orderId: info.orderId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Impossible de générer le lien GeniusPay.");
      }

      const paymentUrl = data.paymentUrl;
      if (!paymentUrl) throw new Error("Lien GeniusPay manquant.");

      window.open(paymentUrl, "_blank", "noopener,noreferrer");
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

  const openWave = () => {
    if (!info.waveUrl) return;
    window.location.href = info.waveUrl;
  };

  const contactAssistance = () => {
    const text = `Bonjour, je souhaite régler ma commande ${info.orderId || orderId || ""} (${
      info.totalAmount ? `${info.totalAmount} F CFA` : "montant à confirmer"
    }).`;
    window.open(`https://wa.me/${ASSISTANCE_PHONE}?text=${encodeURIComponent(text)}`, "_blank");
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-3 bg-slate-50">
        <Loader2 className="w-10 h-10 text-emerald-600 animate-spin" />
        <p className="text-sm font-bold text-slate-500">Chargement des détails de l'article…</p>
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
              <h1 className="text-lg font-black text-slate-900">Règlement au Vendeur</h1>
              <p className="text-xs font-bold tracking-wider uppercase text-slate-400">
                Vendeur : {info.vendeurName}
              </p>
            </div>
          </div>

          {error ? (
            <>
              <div className="flex items-start gap-3 p-4 mb-4 text-sm font-semibold border rounded-2xl bg-amber-50 border-amber-100 text-amber-800">
                <AlertTriangle size={20} className="flex-shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <button
                onClick={contactAssistance}
                className="flex items-center justify-center w-full gap-2 py-4 text-sm font-black text-white uppercase shadow-lg rounded-2xl bg-amber-500 hover:bg-amber-400 shadow-amber-900/20"
              >
                <AlertTriangle size={20} />
                Contacter l'assistance sur WhatsApp
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 p-4 mb-4 border rounded-2xl bg-slate-50 border-slate-100">
                {info.articleImage ? (
                  <img
                    src={info.articleImage}
                    alt={info.articleName}
                    className="object-cover border w-14 h-14 rounded-xl border-slate-200"
                  />
                ) : (
                  <div className="flex items-center justify-center w-14 h-14 rounded-xl bg-slate-200 text-slate-500">
                    <Package size={24} />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-black uppercase text-slate-400 tracking-wider">
                    Article Acheté
                  </p>
                  <h3 className="text-sm font-black truncate text-slate-800">{info.articleName}</h3>
                  <p className="text-xs font-bold text-emerald-600">{info.articlePrice} F CFA</p>
                </div>
              </div>

              <div className="p-4 mb-5 space-y-2 border rounded-2xl bg-slate-50 border-slate-100">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span className="flex items-center gap-1.5">
                    <ShoppingBag size={14} /> Prix de l'article :
                  </span>
                  <span className="font-bold text-slate-800">{info.articlePrice} F CFA</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                  <span className="text-xs font-black uppercase text-slate-500">Total à payer :</span>
                  <span className="text-2xl font-black text-emerald-600">{info.totalAmount} F CFA</span>
                </div>
              </div>

              {info.deliveryPrice > 0 && (
                <div className="flex items-center gap-2 p-3 mb-5 text-xs font-semibold border rounded-2xl bg-amber-50 border-amber-100 text-amber-800">
                  <Truck size={16} className="flex-shrink-0" />
                  <span>
                    Frais de livraison ({info.deliveryPrice} F CFA) à payer{" "}
                    <strong>en espèces, directement au livreur</strong>.
                  </span>
                </div>
              )}

              {/* Sélecteur GeniusPay (principal) / Wave (alternative) */}
              <div className="flex gap-2 mb-4">
                <button
                  type="button"
                  onClick={() => setPaymentMode("geniuspay")}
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
                  Wave (lien / QR)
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
                <button
                  onClick={launchGeniusPay}
                  disabled={isPaying || !info.totalAmount}
                  className="w-full py-4 mb-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black text-sm uppercase shadow-lg shadow-emerald-900/20 flex items-center justify-center gap-2 active:scale-[0.98] transition"
                >
                  {isPaying ? (
                    <>
                      <Loader2 size={20} className="animate-spin" />
                      Ouverture GeniusPay…
                    </>
                  ) : (
                    <>
                      <Zap size={20} />
                      Payer {info.totalAmount} F avec GeniusPay
                      <ExternalLink size={16} />
                    </>
                  )}
                </button>
              ) : (
                <>
                  {info.waveUrl ? (
                    <button
                      onClick={openWave}
                      className="w-full py-4 mb-3 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white font-black text-sm uppercase shadow-lg shadow-sky-900/20 flex items-center justify-center gap-2 active:scale-[0.98] transition"
                    >
                      <Wallet size={20} />
                      Payer {info.totalAmount} F CFA sur Wave
                      <ExternalLink size={16} />
                    </button>
                  ) : (
                    <div className="p-3 mb-3 text-xs font-semibold text-center border rounded-2xl bg-amber-50 border-amber-100 text-amber-800">
                      Le lien direct Wave Business de ce vendeur n'est pas configuré. Utilisez son QR
                      code ci-dessous.
                    </div>
                  )}

                  {info.waveQrURL && (
                    <button
                      onClick={() => setShowQrModal(true)}
                      className="w-full py-3.5 mb-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs uppercase shadow-md flex items-center justify-center gap-2 transition"
                    >
                      <QrCode size={18} />
                      Afficher le QR Code Wave du Vendeur
                    </button>
                  )}
                </>
              )}

              <button
                onClick={contactAssistance}
                className="flex items-center justify-center w-full gap-2 py-3 text-xs font-bold uppercase transition rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700"
              >
                <AlertTriangle size={16} />
                Besoin d'aide avec l'assistance
              </button>
            </>
          )}
        </div>
      </div>

      {showQrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-xs p-6 text-center bg-white shadow-2xl rounded-3xl">
            <h3 className="mb-1 text-sm font-black uppercase text-slate-800">QR Code de Paiement</h3>
            <p className="mb-4 text-xs text-slate-500">Scannez ou enregistrez pour payer</p>
            <div className="flex justify-center p-3 mb-4 border bg-slate-50 rounded-2xl border-slate-100">
              <img
                src={info.waveQrURL}
                alt="QR Code Wave Vendeur"
                className="object-contain p-2 bg-white border shadow-sm w-52 h-52 rounded-xl border-slate-200"
              />
            </div>
            <button
              onClick={() => setShowQrModal(false)}
              className="w-full py-3 text-xs font-bold text-white uppercase transition shadow rounded-xl bg-slate-900 hover:bg-slate-800"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
