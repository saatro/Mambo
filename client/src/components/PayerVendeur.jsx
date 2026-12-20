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
  CreditCard,
} from "lucide-react";
import { auth, db } from "../firebase";

const API_BASE_URL = (
  process.env.REACT_APP_API_URL || "https://mambo-livraison-service-web.onrender.com"
).replace(/\/+$/, "");

const ASSISTANCE_PHONE = "2250778073456";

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

  if (isImageUrl(s)) return null;

  if (s.includes("pay.wave.com/m/")) {
    return s.startsWith("http") ? s : `https://${s}`;
  }

  if (s.toLowerCase().startsWith("m_")) {
    return `https://pay.wave.com/m/${s}/c/ci/`;
  }

  return null;
}

function extractCheckoutUrl(payload) {
  if (!payload || typeof payload !== "object") return null;
  const candidates = [
    payload.checkout_url,
    payload.checkoutUrl,
    payload.payment_url,
    payload.paymentUrl,
    payload.authorization_url,
    payload.url,
    payload.data?.checkout_url,
    payload.data?.checkoutUrl,
    payload.data?.payment_url,
    payload.data?.paymentUrl,
    payload.data?.authorization_url,
    payload.data?.url,
  ];
  const found = candidates.find((u) => typeof u === "string" && /^https?:\/\//i.test(u.trim()));
  return found ? found.trim() : null;
}

export default function PayerVendeur() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showQrModal, setShowQrModal] = useState(false);
  const [payMessage, setPayMessage] = useState(null);
  const [isPayingSasPay, setIsPayingSasPay] = useState(false);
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

        if (vendeurUid) {
          const vSnap = await getDoc(doc(db, "users", vendeurUid));
          if (vSnap.exists()) {
            const vd = vSnap.data();
            vendeurName = vd.nomComplet || vd.nomBoutique || vd.enseigne || vd.nom || vendeurName;
            waveQrURL = vd.waveQrURL || null;

            const possibleLink = vd.waveMerchantUrl || vd.waveMerchant || vd.waveLink;
            if (possibleLink && possibleLink.trim() !== "") {
              waveRaw = possibleLink.trim();
            } else if (!waveRaw) {
              waveRaw = vd.telephone || vd.phone || "";
            }
          }
        }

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
        const waveDisplay = "Compte Wave Marchand";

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
        setTimeout(() => navigate(-1), 1800);
      }
    });

    return () => unsub();
  }, [info.orderId, navigate]);

  const handlePayWithSasPay = async () => {
    const amountToPay = Number(info.totalAmount || 0);
    if (!amountToPay || amountToPay <= 0) {
      setPayMessage({ type: "error", text: "Montant à payer invalide." });
      return;
    }

    setIsPayingSasPay(true);
    setPayMessage({ type: "info", text: "Initialisation du paiement SasPay…" });

    try {
      const currentUser = auth.currentUser;
      const headers = { "Content-Type": "application/json" };
      if (currentUser) {
        const idToken = await currentUser.getIdToken();
        headers.Authorization = `Bearer ${idToken}`;
      }

      const res = await fetch(`${API_BASE_URL}/api/payments/saspay/init`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          orderId: info.orderId || orderId || null,
          courseId: courseId || null,
          amount: amountToPay,
          phone: info.clientPhone || currentUser?.phoneNumber || undefined,
          customerName: info.clientName || currentUser?.displayName || "Client Mambo",
          purpose: "vendor_order",
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.success === false) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Impossible d'initialiser le paiement SasPay."
        );
      }

      const checkoutUrl = extractCheckoutUrl(payload);
      if (checkoutUrl) {
        window.open(checkoutUrl, "_blank", "noopener,noreferrer");
      }

      setPayMessage({
        type: "info",
        text: checkoutUrl
          ? "Page SasPay ouverte. Finalisez le paiement, la validation est automatique."
          : "Demande SasPay envoyée. En attente de confirmation du paiement.",
      });
    } catch (e) {
      console.error(e);
      setPayMessage({
        type: "error",
        text: e.message || "Erreur lors de l'initialisation SasPay.",
      });
    } finally {
      setIsPayingSasPay(false);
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

              <button
                type="button"
                onClick={handlePayWithSasPay}
                disabled={isPayingSasPay || !info.totalAmount}
                className="w-full py-4 mb-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-black text-sm uppercase shadow-lg shadow-indigo-900/20 flex items-center justify-center gap-2 active:scale-[0.98] transition"
              >
                {isPayingSasPay ? (
                  <Loader2 size={20} className="animate-spin" />
                ) : (
                  <CreditCard size={20} />
                )}
                <span>
                  {isPayingSasPay
                    ? "Initialisation SasPay…"
                    : `Payer ${info.totalAmount} F CFA avec SasPay`}
                </span>
                <ExternalLink size={16} />
              </button>

              {info.waveUrl ? (
                <button
                  type="button"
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
                  type="button"
                  onClick={() => setShowQrModal(true)}
                  className="w-full py-3.5 mb-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs uppercase shadow-md flex items-center justify-center gap-2 transition"
                >
                  <QrCode size={18} />
                  Afficher le QR Code Wave du Vendeur
                </button>
              )}

              <button
                type="button"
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
              type="button"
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
