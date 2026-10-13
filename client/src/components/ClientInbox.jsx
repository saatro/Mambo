/* eslint-disable no-unused-vars */
import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  getDoc,
  getDocs,
  limit,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db, auth } from "../firebase";
import {
  Inbox,
  Mail,
  Clock,
  Loader2,
  Sparkles,
  Truck,
  User,
  Filter,
  AlertCircle,
  Volume2,
  VolumeX,
  CheckCheck,
  CheckCircle2,
  MapPin,
  UserCheck,
  PackageCheck,
  Package,
  ChevronDown,
  ChevronUp,
  History,
  X,
  ExternalLink,
  ArrowLeft,
  ShoppingBag,
} from "lucide-react";

const MUTE_KEY = "mambo_inbox_muted";

/* ---------- Son de notification (Web Audio) ---------- */
let sharedAudioCtx = null;
const getAudioCtx = () => {
  try {
    if (!sharedAudioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      sharedAudioCtx = new Ctx();
    }
    return sharedAudioCtx;
  } catch (e) {
    return null;
  }
};

const playNotificationSound = () => {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === "suspended") ctx.resume();
    const now = ctx.currentTime;
    [
      { f: 587.33, t: 0, d: 0.16 },
      { f: 880, t: 0.14, d: 0.28 },
    ].forEach(({ f, t, d }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, now + t);
      gain.gain.setValueAtTime(0.0001, now + t);
      gain.gain.exponentialRampToValueAtTime(0.18, now + t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + t + d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + t);
      osc.stop(now + t + d + 0.02);
    });
    if (navigator.vibrate) navigator.vibrate([80, 40, 80]);
  } catch (e) {
    /* le navigateur peut bloquer le son */
  }
};

/* ---------- Helpers d'affichage ---------- */
const toDate = (ts) => {
  if (!ts) return null;
  if (ts.toDate) return ts.toDate();
  if (ts.seconds) return new Date(ts.seconds * 1000);
  return null;
};

const formatTime = (ts) => {
  const d = toDate(ts);
  if (!d) return "À l'instant";
  return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
};

const formatRelative = (ts) => {
  const d = toDate(ts);
  if (!d) return "À l'instant";
  const diff = Math.max(0, Date.now() - d.getTime());
  const min = Math.floor(diff / 60000);
  if (min < 1) return "À l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" }) + " · " + formatTime(ts);
};

const dayLabel = (ts) => {
  const d = toDate(ts);
  if (!d) return "Aujourd'hui";
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(d, today)) return "Aujourd'hui";
  if (same(d, yest)) return "Hier";
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
};

const getStepMeta = (msg) => {
  const t = (msg.text || "").toLowerCase();
  if (t.includes("livrée") || t.includes("livree"))
    return { icon: <CheckCircle2 size={16} />, label: "Livrée", bg: "#ecfdf5", color: "#059669", border: "#a7f3d0" };
  if (t.includes("en route") || t.includes("récupéré") || t.includes("recupere") || t.includes("pris la route"))
    return { icon: <Truck size={16} />, label: "En route", bg: "#fff7ed", color: "#ea580c", border: "#fed7aa" };
  if (t.includes("arrivé") || t.includes("arrive"))
    return { icon: <MapPin size={16} />, label: "Au ramassage", bg: "#faf5ff", color: "#9333ea", border: "#e9d5ff" };
  if (t.includes("pris en charge") || t.includes("accepté") || t.includes("accepte"))
    return { icon: <UserCheck size={16} />, label: "Livreur assigné", bg: "#eff6ff", color: "#2563eb", border: "#bfdbfe" };
  if (t.includes("enregistrée") || t.includes("enregistree"))
    return { icon: <PackageCheck size={16} />, label: "Commande reçue", bg: "#f0fdf4", color: "#16a34a", border: "#bbf7d0" };
  const role = msg.role || msg.senderRole;
  if (role === "livreur" || msg.senderId?.includes("driver"))
    return { icon: <Truck size={16} />, label: "Livreur", bg: "#fefce8", color: "#ca8a04", border: "#fef08a" };
  if (role === "system" || msg.senderId === "system_mambo")
    return { icon: <Sparkles size={16} />, label: "Système", bg: "#eff6ff", color: "#2563eb", border: "#bfdbfe" };
  return { icon: <User size={16} />, label: "Support", bg: "#f0fdf4", color: "#16a34a", border: "#bbf7d0" };
};

/* ---------- Sous-composant pour le corps du détail avec carte article ---------- */
function DetailBodyWrapper({ selectedMessage, activeOrderId }) {
  const navigate = useNavigate();
  const [orderDetails, setOrderDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const isPaymentMsg =
    selectedMessage.text?.toLowerCase().includes("règlement") ||
    selectedMessage.text?.toLowerCase().includes("reglement") ||
    selectedMessage.text?.toLowerCase().includes("vendeur via wave") ||
    selectedMessage.text?.toLowerCase().includes("payer le vendeur") ||
    selectedMessage.text?.toLowerCase().includes("régler le vendeur") ||
    selectedMessage.text?.toLowerCase().includes("regler le vendeur");

  const extractedOrderId = useMemo(() => {
    if (selectedMessage.orderId) return selectedMessage.orderId;
    if (activeOrderId) return activeOrderId;
    const match = selectedMessage.text?.match(/MG-[A-Z0-9-]+/i);
    return match ? match[0] : "";
  }, [selectedMessage, activeOrderId]);

  const courseId = selectedMessage.courseId || "";

  useEffect(() => {
    let active = true;
    async function fetchOrderInfo() {
      if (!isPaymentMsg) return;
      setLoadingDetails(true);

      try {
        let name = "Article commandé";
        let image = null;
        let price = 0;
        let boutique = "";
        let vendorId = "";
        let waveRaw = "";
        let waveQrUrl = "";

        let snap = null;
        if (selectedMessage.orderDocId) {
          const direct = await getDoc(doc(db, "orders", selectedMessage.orderDocId));
          if (direct.exists()) snap = direct;
        }
        if (!snap && extractedOrderId) {
          const matchQuery = query(
            collection(db, "orders"),
            where("orderId", "==", extractedOrderId),
            limit(1)
          );
          const matchSnap = await getDocs(matchQuery);
          if (!matchSnap.empty) snap = matchSnap.docs[0];
        }
        if (snap && snap.exists()) {
            const data = snap.data();

            if (Array.isArray(data.items) && data.items.length > 0) {
              const firstItem = data.items[0];
              name = data.items.map((i) => i.nom || i.name || i.title).filter(Boolean).join(", ");
              image = firstItem?.image || firstItem?.imageUrl || firstItem?.photo || null;
              price = Number(firstItem?.prix || firstItem?.price || data.amount || 0);
              boutique = firstItem?.nomBoutique || data.nomBoutique || "";
              vendorId = firstItem?.vendeurId || data.vendeurId || "";
              waveRaw = firstItem?.waveMerchantUrl || data.waveMerchantUrl || "";
              waveQrUrl = firstItem?.waveQrURL || data.waveQrURL || "";
            } else {
              name = data.articleName || data.nomArticle || data.nom || name;
              image = data.articleImage || data.imageUrl || data.image || null;
              price = Number(data.amount || data.prixArticle || 0);
              boutique = data.nomBoutique || "";
              vendorId = data.vendeurId || "";
              waveRaw = data.waveMerchantUrl || "";
              waveQrUrl = data.waveQrURL || "";
            }
        }

        if (active) {
          setOrderDetails({ name, image, price, boutique, vendorId, waveRaw, waveQrUrl });
          setLoadingDetails(false);
        }
      } catch (err) {
        if (active) setLoadingDetails(false);
      }
    }

    fetchOrderInfo();
    return () => { active = false; };
  }, [isPaymentMsg, extractedOrderId, courseId, selectedMessage]);

  return (
    <div style={styles.detailBody}>
      <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.6, color: "#1e293b" }}>
        {selectedMessage.text}
      </p>

      {isPaymentMsg && (
        <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid #e2e8f0" }}>
          {loadingDetails ? (
            <div style={{ fontSize: 12, color: "#64748b", fontStyle: "italic" }}>Chargement...</div>
          ) : orderDetails ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 14, backgroundColor: "#f8fafc", borderRadius: 12, border: "1px solid #e2e8f0", marginBottom: 16 }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
                {orderDetails.image ? (
                  <img src={orderDetails.image} alt={orderDetails.name} style={{ width: 64, height: 64, borderRadius: 10, objectFit: "cover", flexShrink: 0 }} />
                ) : (
                  <div style={{ width: 64, height: 64, borderRadius: 10, backgroundColor: "#e2e8f0", display: "flex", alignItems: "center", justifyContent: "center", color: "#64748b", flexShrink: 0 }}>
                    <Package size={28} />
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 10, fontWeight: 800, color: "#64748b", textTransform: "uppercase" }}>Article à régler</span>
                  <div style={{ fontSize: 15, fontWeight: 800, color: "#0f172a", marginTop: 2 }}>{orderDetails.name}</div>
                  {orderDetails.boutique && <div style={{ fontSize: 12, fontWeight: 600, color: "#475569", marginTop: 2 }}>Vendeur : <strong>{orderDetails.boutique}</strong></div>}
                  <div style={{ fontSize: 14, fontWeight: 800, color: "#059669", marginTop: 4 }}>Montant : {orderDetails.price > 0 ? `${orderDetails.price.toLocaleString("fr-FR")} F CFA` : "Non spécifié"}</div>
                </div>
              </div>
            </div>
          ) : null}

          <button
            onClick={() => {
              const params = new URLSearchParams();
              if (extractedOrderId) params.set("orderId", extractedOrderId);
              if (courseId) params.set("courseId", courseId);
              if (orderDetails?.vendorId) params.set("vendeurId", orderDetails.vendorId);
              if (orderDetails?.waveRaw) params.set("wave", orderDetails.waveRaw);
              if (orderDetails?.waveQrUrl) params.set("waveQr", orderDetails.waveQrUrl);
              navigate(`/payer-vendeur?${params.toString()}`);
            }}
            style={{ width: "100%", backgroundColor: "#16a34a", color: "#ffffff", border: "none", borderRadius: 10, padding: "12px 16px", fontSize: 13, fontWeight: 800, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
          >
            💳 Régler l'article via Wave <ExternalLink size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

export default function ClientInbox({ currentOrder, orderId }) {
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};

  const [selectedMessage, setSelectedMessage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  const [muted, setMuted] = useState(() => localStorage.getItem(MUTE_KEY) === "1");
  const [, forceTick] = useState(0);

  const [completedOrderIds, setCompletedOrderIds] = useState(new Set());
  const [expandedOrders, setExpandedOrders] = useState({});

  const mutedRef = useRef(muted);
  const seenIdsRef = useRef(new Set());
  const seededRef = useRef(false);

  useEffect(() => {
    mutedRef.current = muted;
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  }, [muted]);

  useEffect(() => {
    const unlock = () => {
      const ctx = getAudioCtx();
      if (ctx && ctx.state === "suspended") ctx.resume();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  useEffect(() => {
    const t = setInterval(() => forceTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  const extractOrderId = () => {
    if (typeof orderId === "string" && orderId.trim()) return orderId.trim();
    const obj = currentOrder || state.currentOrder || state;
    if (typeof obj === "string" && obj.trim()) return obj.trim();
    if (typeof obj === "object" && obj !== null) {
      if (obj.orderId) return String(obj.orderId);
      if (obj.id) return String(obj.id);
    }
    return localStorage.getItem("mambo_last_order_id") || "";
  };

  const activeOrderId = extractOrderId();

  useEffect(() => {
    if (activeOrderId) localStorage.setItem("mambo_last_order_id", activeOrderId);
  }, [activeOrderId]);

  const [uid, setUid] = useState(auth.currentUser?.uid || null);
  const [byReceiver, setByReceiver] = useState([]);
  const [byOrder, setByOrder] = useState([]);

  useEffect(() => {
    const unsub = auth.onAuthStateChanged((u) => {
      setUid(u?.uid || null);
      if (!u) setLoading(false);
    });
    return () => unsub();
  }, []);

  const toList = (snapshot) => snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));

  useEffect(() => {
    if (!uid) return;
    setLoading(true);
    const q = query(collection(db, "inAppMessages"), where("receiverId", "==", uid));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setByReceiver(toList(snapshot));
      setLoading(false);
    }, () => setLoading(false));
    return () => unsubscribe();
  }, [uid]);

  useEffect(() => {
    if (!activeOrderId) {
      setByOrder([]);
      return;
    }
    const q = query(collection(db, "inAppMessages"), where("orderId", "==", activeOrderId));
    const unsubscribe = onSnapshot(q, (snapshot) => setByOrder(toList(snapshot)), () => {});
    return () => unsubscribe();
  }, [activeOrderId]);

  // Récupération des commandes terminées dans Firestore
  useEffect(() => {
    if (!uid) return;
    const qCompleted = query(
      collection(db, "orders"),
      where("userId", "==", uid),
      where("status", "in", ["completed", "livre", "livree"])
    );
    const unsub = onSnapshot(qCompleted, (snapshot) => {
      const ids = new Set();
      snapshot.docs.forEach((docSnap) => {
        const d = docSnap.data();
        if (d.orderId) ids.add(String(d.orderId));
        if (docSnap.id) ids.add(String(docSnap.id));
      });
      setCompletedOrderIds(ids);
    });
    return () => unsub();
  }, [uid]);

  useEffect(() => {
    if (!uid && !activeOrderId) setLoading(false);
  }, [uid, activeOrderId]);

  const messages = useMemo(() => {
    const map = new Map();
    [...byReceiver, ...byOrder].forEach((m) => map.set(m.id, m));
    return Array.from(map.values()).sort(
      (a, b) => (b.timestamp?.seconds || 0) - (a.timestamp?.seconds || 0)
    );
  }, [byReceiver, byOrder]);

  useEffect(() => {
    if (loading) return;
    if (!seededRef.current) {
      messages.forEach((m) => seenIdsRef.current.add(m.id));
      seededRef.current = true;
      return;
    }
    const fresh = messages.filter((m) => !seenIdsRef.current.has(m.id));
    if (fresh.length > 0) {
      fresh.forEach((m) => seenIdsRef.current.add(m.id));
      if (!mutedRef.current && fresh.some((m) => !m.read)) playNotificationSound();
    }
  }, [messages, loading]);

  const latestId = messages[0]?.id || null;

  const handleSelectMessage = async (msg) => {
    setSelectedMessage(msg);
    if (!msg.read) {
      try {
        await updateDoc(doc(db, "inAppMessages", msg.id), { read: true });
      } catch (err) {}
    }
  };

  const unreadMessages = useMemo(() => messages.filter((m) => !m.read), [messages]);
  const unreadCount = unreadMessages.length;

  const markAllAsRead = useCallback(async () => {
    if (unreadMessages.length === 0) return;
    try {
      const batch = writeBatch(db);
      unreadMessages.slice(0, 450).forEach((m) => {
        batch.update(doc(db, "inAppMessages", m.id), { read: true });
      });
      await batch.commit();
    } catch (err) {}
  }, [unreadMessages]);

  const filteredMessages = useMemo(() => {
    return messages.filter((m) => (filter === "unread" ? !m.read : true));
  }, [messages, filter]);

  // SÉPARATION DES MESSAGES PAR COMMANDE GLOBALE
  const { currentOrderMessages, pastOrdersMap } = useMemo(() => {
    const current = [];
    const pastMap = {};

    // 1. Identifier TOUS les orderId dont au moins un message annonce "livrée"
    const orderIdsWithDeliveryMsg = new Set();
    filteredMessages.forEach((msg) => {
      const text = (msg.text || "").toLowerCase();
      if (
        text.includes("livrée") || 
        text.includes("livree") || 
        text.includes("livré avec succès") || 
        text.includes("terminée")
      ) {
        if (msg.orderId) orderIdsWithDeliveryMsg.add(String(msg.orderId));
      }
    });

    // 2. Ranger TOUS les messages de ces commandes dans pastMap (Historique)
    filteredMessages.forEach((msg) => {
      const msgOrderId = msg.orderId ? String(msg.orderId) : "GENERAL";

      const isCompletedInDB = msgOrderId && completedOrderIds.has(msgOrderId);
      const isCompletedByMsg = msgOrderId && orderIdsWithDeliveryMsg.has(msgOrderId);

      if (isCompletedInDB || isCompletedByMsg) {
        if (!pastMap[msgOrderId]) pastMap[msgOrderId] = [];
        pastMap[msgOrderId].push(msg);
      } else {
        current.push(msg);
      }
    });

    return { currentOrderMessages: current, pastOrdersMap: pastMap };
  }, [filteredMessages, completedOrderIds]);

  const toggleExpandOrder = (ordId) => {
    setExpandedOrders((prev) => ({ ...prev, [ordId]: !prev[ordId] }));
  };

  const renderMessageCard = (msg) => {
    const isLatest = msg.id === latestId;
    const meta = getStepMeta(msg);
    const unread = !msg.read;

    return (
      <div
        key={msg.id}
        onClick={() => handleSelectMessage(msg)}
        style={{
          ...styles.messageItem,
          backgroundColor: isLatest ? "#f0f9ff" : unread ? "#fafafa" : "#ffffff",
          borderLeft: isLatest ? "5px solid #0284c7" : unread ? "4px solid #38bdf8" : "4px solid transparent",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span style={{ ...styles.badgeTag, background: meta.bg, color: meta.color, borderColor: meta.border }}>
              {meta.icon} {meta.label}
            </span>
            {isLatest && <span style={styles.latestPill}>DERNIER</span>}
            {msg.orderId && <span style={styles.orderTag}>#{msg.orderId}</span>}
          </div>
          <span style={{ fontSize: 11, color: "#94a3b8", whiteSpace: "nowrap" }}>
            {formatRelative(msg.timestamp)}
          </span>
        </div>

        <h4 style={{ margin: "0 0 4px 0", fontSize: 13, fontWeight: unread ? 700 : 600, color: "#0f172a", display: "flex", alignItems: "center", gap: 6 }}>
          {unread && <span style={styles.unreadDot} />}
          {msg.senderName || "Mambo Express"}
        </h4>

        <p style={{ ...styles.previewText, fontSize: 12, color: unread ? "#334155" : "#64748b" }}>
          {msg.text}
        </p>
      </div>
    );
  };

  return (
    <div style={styles.cardContainer}>
      <div style={styles.header}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button onClick={() => navigate(-1)} style={styles.backBtn} title="Retour" aria-label="Retour">
            <ArrowLeft size={18} color="#0f172a" />
          </button>
          <div style={styles.iconCircle}>
            <Inbox size={20} color="#0284c7" />
          </div>
          <div>
            <h3 style={styles.headerTitle}>Messages & Notifications</h3>
            <p style={styles.headerSubtitle}>{activeOrderId ? `Commande #${activeOrderId}` : "Boîte de réception"}</p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            onClick={() => setFilter(filter === "all" ? "unread" : "all")}
            style={{ ...styles.filterBtn, background: filter === "unread" ? "#0284c7" : "#f1f5f9", color: filter === "unread" ? "#ffffff" : "#475569" }}
          >
            <Filter size={13} /> {filter === "unread" ? "Non lus" : "Tous"}
          </button>
          <button
            onClick={() => setMuted((m) => !m)}
            style={{ ...styles.filterBtn, background: muted ? "#fee2e2" : "#f1f5f9", color: muted ? "#b91c1c" : "#475569" }}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          {unreadCount > 0 && (
            <button onClick={markAllAsRead} style={styles.filterBtn}>
              <CheckCheck size={14} /> Tout lire
            </button>
          )}
        </div>
      </div>

      <div style={styles.bodyLayout}>
        {loading ? (
          <div style={styles.loadingBox}>
            <Loader2 className="animate-spin" size={22} color="#0284c7" />
            <span style={{ fontSize: 13, color: "#64748b" }}>Chargement...</span>
          </div>
        ) : (
          <div style={styles.listColumn}>
            {filteredMessages.length === 0 ? (
              <div style={styles.emptyState}>
                <Mail size={36} color="#cbd5e1" />
                <p style={{ margin: "10px 0 0", fontSize: 14, fontWeight: 600, color: "#64748b" }}>Aucun message</p>
              </div>
            ) : (
              <>
                {/* Messages d'une commande en cours */}
                {currentOrderMessages.map(renderMessageCard)}

                {/* HISTORIQUE DE TOUTES LES COMMANDES LIVRÉES/TERMINÉES */}
                {Object.keys(pastOrdersMap).length > 0 && (
                  <div style={{ marginTop: 20, borderTop: "2px dashed #e2e8f0", paddingTop: 10 }}>
                    <div style={{ padding: "10px 16px", fontSize: 11, fontWeight: 800, textTransform: "uppercase", color: "#64748b" }}>
                      Commandes Terminées & Livrées ({Object.keys(pastOrdersMap).length})
                    </div>

                    {Object.entries(pastOrdersMap).map(([ordId, msgs]) => {
                      const isExpanded = !!expandedOrders[ordId];
                      const lastMsg = msgs[0];

                      return (
                        <div key={ordId} style={{ margin: "8px 16px", border: "1px solid #e2e8f0", borderRadius: 12, overflow: "hidden", backgroundColor: "#fafafa" }}>
                          {/* En-tête cliquable : affiche le titre et le nombre total de messages */}
                          <div
                            onClick={() => toggleExpandOrder(ordId)}
                            style={{ padding: 14, display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer", backgroundColor: isExpanded ? "#f1f5f9" : "#ffffff" }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <div style={{ width: 32, height: 32, borderRadius: 8, background: "#dcfce7", display: "flex", alignItems: "center", justifyContent: "center", color: "#16a34a" }}>
                                <ShoppingBag size={16} />
                              </div>
                              <div>
                                <div style={{ fontSize: 13, fontWeight: 800, color: "#0f172a" }}>
                                  Commande #{ordId !== "GENERAL" ? ordId : "Passée"}
                                </div>
                                <div style={{ fontSize: 11, color: "#64748b" }}>
                                  {msgs.length} message{msgs.length > 1 ? "s" : ""} · {formatRelative(lastMsg?.timestamp)}
                                </div>
                              </div>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#059669", fontSize: 12, fontWeight: 700 }}>
                              <span>Livrée</span>
                              {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                            </div>
                          </div>

                          {/* Dépliage des 5 messages de la course */}
                          {isExpanded && (
                            <div style={{ borderTop: "1px solid #e2e8f0", backgroundColor: "#ffffff", padding: "8px 0" }}>
                              <div style={{ padding: "4px 16px", fontSize: 10, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase" }}>
                                Historique complet de la livraison :
                              </div>
                              {msgs.map((m) => (
                                <div key={m.id} style={{ padding: "10px 16px", borderBottom: "1px solid #f1f5f9", cursor: "pointer" }} onClick={() => handleSelectMessage(m)}>
                                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "#64748b", marginBottom: 2 }}>
                                    <strong>{m.senderName || "Mambo"}</strong>
                                    <span>{formatRelative(m.timestamp)}</span>
                                  </div>
                                  <p style={{ margin: 0, fontSize: 12, color: "#334155" }}>{m.text}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* MODAL DE DÉTAIL */}
      {selectedMessage && (
        <div style={styles.modalOverlay} onClick={() => setSelectedMessage(null)}>
          <div style={styles.drawerContainer} onClick={(e) => e.stopPropagation()}>
            <div style={styles.drawerHeader}>
              <span style={{ fontSize: 13, fontWeight: 800 }}>Détail du message</span>
              <button onClick={() => setSelectedMessage(null)} style={styles.closeIconButton}><X size={20} /></button>
            </div>
            <div style={styles.drawerContent}>
              <DetailBodyWrapper selectedMessage={selectedMessage} activeOrderId={activeOrderId} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  cardContainer: { background: "#ffffff", borderRadius: 16, border: "1px solid #e2e8f0", boxShadow: "0 4px 20px -2px rgba(0, 0, 0, 0.05)", overflow: "hidden", margin: "0 auto", width: "100%", position: "relative" },
  header: { padding: "16px 20px", background: "#f8fafc", borderBottom: "1px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 },
  backBtn: { background: "#f1f5f9", border: "1px solid #cbd5e1", borderRadius: 10, padding: 8, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" },
  iconCircle: { width: 38, height: 38, borderRadius: 10, background: "#e0f2fe", display: "flex", alignItems: "center", justifyContent: "center" },
  headerTitle: { margin: 0, fontSize: 16, fontWeight: 800, color: "#0f172a" },
  headerSubtitle: { margin: 0, fontSize: 12, color: "#64748b", fontWeight: 500 },
  filterBtn: { display: "flex", alignItems: "center", gap: 6, border: "none", background: "#f1f5f9", color: "#475569", padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer" },
  bodyLayout: { display: "flex", flexDirection: "column" },
  loadingBox: { width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, padding: 40 },
  listColumn: { overflowY: "auto", maxHeight: "75vh" },
  emptyState: { padding: 40, textAlign: "center" },
  messageItem: { padding: "14px 18px", borderBottom: "1px solid #f1f5f9", cursor: "pointer" },
  latestPill: { background: "#0284c7", color: "#ffffff", fontSize: 9, fontWeight: 800, padding: "2px 7px", borderRadius: 20 },
  orderTag: { background: "#f1f5f9", color: "#475569", fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 4, border: "1px solid #cbd5e1" },
  unreadDot: { width: 8, height: 8, borderRadius: "50%", background: "#0284c7", display: "inline-block", flexShrink: 0 },
  badgeTag: { display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 6, border: "1px solid" },
  previewText: { margin: 0, lineHeight: 1.45, display: "-webkit-box", WebkitBoxOrient: "vertical", overflow: "hidden", WebkitLineClamp: 2 },
  modalOverlay: { position: "fixed", inset: 0, backgroundColor: "rgba(15, 23, 42, 0.5)", backdropFilter: "blur(4px)", zIndex: 9999, display: "flex", justifyContent: "flex-end" },
  drawerContainer: { width: "100%", maxWidth: "480px", height: "100%", backgroundColor: "#ffffff", display: "flex", flexDirection: "column" },
  drawerHeader: { padding: "16px 20px", borderBottom: "1px solid #e2e8f0", display: "flex", alignItems: "center", justifyContent: "space-between", backgroundColor: "#f8fafc" },
  closeIconButton: { background: "transparent", border: "none", cursor: "pointer" },
  drawerContent: { padding: "20px", flex: 1, overflowY: "auto" },
  detailBody: { background: "#f8fafc", padding: 18, borderRadius: 14, border: "1px solid #e2e8f0" },
};