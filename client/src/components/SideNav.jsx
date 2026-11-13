import React, { useRef, useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { 
  FaSignOutAlt, 
  FaUser, 
  FaHome, 
  FaShoppingBag, 
  FaStore,
  FaQrcode,
  FaTimes,
  FaWallet,
  FaInbox,
  FaTruck,
  FaHistory,
  FaMapMarkedAlt,
  FaChevronDown
} from "react-icons/fa";
import { QRCodeSVG } from "qrcode.react";
import { auth, db } from "../firebase";
import { signOut, onAuthStateChanged } from "firebase/auth";
import { collection, query, where, onSnapshot, doc } from "firebase/firestore";
import "./SideMenu.css";
import "./SideNavTracking.css";

// Statuts d'une course encore suivable sur la page /tracking/:id
const TRACKABLE_STATUSES = ["pending", "offering", "accepted", "arrived_at_pickup", "ready_for_pickup", "in_transit", "arrived_at_client"];

const TRACK_STATUS_FR = {
  pending: "En attente",
  offering: "Recherche d'un livreur",
  accepted: "Livreur en route",
  arrived_at_pickup: "Livreur au ramassage",
  ready_for_pickup: "Colis prêt",
  in_transit: "En cours de livraison",
  arrived_at_client: "Livreur arrivé",
};

const toMillis = (t) => (t?.toMillis ? t.toMillis() : typeof t === "number" ? t : (t?.seconds || 0) * 1000);

export default function SideNav({ isOpen, onClose, onOpen, unreadCount = 0 }) {
  const navigate = useNavigate();
  const menuRef = useRef(null);
  const [clientSolde, setClientSolde] = useState(0);
  const [showQrModal, setShowQrModal] = useState(false);
  const [pendingDeliveries, setPendingDeliveries] = useState(0);
  const [localUnreadMessages, setLocalUnreadMessages] = useState(0);

  // Commandes en cours (collection "courses") : permet de revenir à leur suivi en un tap
  const [authUid, setAuthUid] = useState(() => auth.currentUser?.uid || null);
  const [activeCourses, setActiveCourses] = useState([]);
  const [showTrackList, setShowTrackList] = useState(false);

  // États pour le drag progressif (glissement du doigt)
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartX = useRef(0);

  // Ouverture progressive : le panneau suit le doigt pendant le glissement depuis la languette
  const [edgeActive, setEdgeActive] = useState(false);
  const [edgeX, setEdgeX] = useState(0);
  const [edgeSettling, setEdgeSettling] = useState(false);
  const [openedByDrag, setOpenedByDrag] = useState(false);
  const edgeStartX = useRef(0);
  const EDGE_OPEN_RATIO = 0.21;
  const SETTLE_MS = 200;
  const CLOSE_ON_OUTSIDE_CLICK = false;
  const CLOSE_DRAG_RATIO = 0.21;
  const AUTO_CLOSE_MS = 10000;
  const idleTimerRef = useRef(null);

  // Gestion du Double Tap pour ouvrir le menu
  const lastTapTimeRef = useRef(0);
  const DOUBLE_TAP_DELAY = 300;

  const handleEdgeDoubleTapOrClick = (e) => {
    const currentTime = new Date().getTime();
    const tapLength = currentTime - lastTapTimeRef.current;
    if (tapLength < DOUBLE_TAP_DELAY && tapLength > 0) {
      e.preventDefault();
      if (onOpen) onOpen();
    }
    lastTapTimeRef.current = currentTime;
  };

  const shareUrl = "https://livraison-moto.web.app";

  // Écoute du solde client en temps réel
  useEffect(() => {
    if (!auth.currentUser) return;
    const unsub = onSnapshot(doc(db, "users", auth.currentUser.uid), (docSnap) => {
      if (docSnap.exists()) {
        setClientSolde(Number(docSnap.data().solde || docSnap.data().jetons || 0));
      }
    });
    return () => unsub();
  }, []);

  // Écoute des livraisons en cours
  useEffect(() => {
    if (!isOpen || !auth.currentUser) return;
    const q = query(
      collection(db, "livraisons"),
      where("clientId", "==", auth.currentUser.uid),
      where("status", "in", ["pending", "accepted", "picked_up"])
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setPendingDeliveries(snapshot.size);
    });
    return () => unsubscribe();
  }, [isOpen]);

  // Écoute en temps réel des messages non lus pour détecter les alertes
  useEffect(() => {
    if (!auth.currentUser) return;
    const qMessages = query(
      collection(db, "inAppMessages"),
      where("receiverId", "==", auth.currentUser.uid),
      where("read", "==", false)
    );
    const unsubscribeMessages = onSnapshot(qMessages, (snapshot) => {
      setLocalUnreadMessages(snapshot.size);
    });
    return () => unsubscribeMessages();
  }, []);

  const totalUnread = unreadCount > 0 ? unreadCount : localUnreadMessages;
  const hasUnread = totalUnread > 0;

  // Au rechargement, auth.currentUser est null un court instant : on attend onAuthStateChanged
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setAuthUid(u?.uid || null));
    return () => unsub();
  }, []);

  // Écoute en temps réel des commandes en cours du client
  useEffect(() => {
    if (!authUid) {
      setActiveCourses([]);
      return undefined;
    }
    const q = query(
      collection(db, "courses"),
      where("clientId", "==", authUid),
      where("status", "in", TRACKABLE_STATUSES)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setActiveCourses(list);
      },
      (err) => console.warn("Commandes en cours:", err)
    );
    return () => unsub();
  }, [authUid]);

  useEffect(() => {
    if (!isOpen || activeCourses.length < 2) setShowTrackList(false);
  }, [isOpen, activeCourses.length]);

  const handleTouchStart = (e) => {
    dragStartX.current = e.touches[0].clientX;
    setIsDragging(true);
  };

  const handleTouchMove = (e) => {
    if (!isDragging) return;
    const currentX = e.touches[0].clientX;
    const diff = currentX - dragStartX.current;
    if (diff < 0) {
      setDragOffset(Math.max(diff, -getPanelWidth()));
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
    if (dragOffset < -getPanelWidth() * CLOSE_DRAG_RATIO) {
      onClose();
    }
    setDragOffset(0);
  };

  const getPanelWidth = () =>
    menuRef.current?.offsetWidth || Math.min(window.innerWidth * 0.8, 320);

  const handleEdgeDown = (e) => {
    if (edgeSettling) return;
    if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId);
    edgeStartX.current = e.clientX;
    setEdgeX(0);
    setEdgeActive(true);
  };

  const handleEdgeMove = (e) => {
    if (!edgeActive || edgeSettling) return;
    const w = getPanelWidth();
    setEdgeX(Math.max(0, Math.min(w, e.clientX - edgeStartX.current)));
  };

  const handleEdgeUp = () => {
    if (!edgeActive || edgeSettling) return;
    const w = getPanelWidth();
    const shouldOpen = edgeX > w * EDGE_OPEN_RATIO;
    setEdgeSettling(true);
    setEdgeX(shouldOpen ? w : 0);
    setTimeout(() => {
      if (shouldOpen) {
        setOpenedByDrag(true);
        if (onOpen) onOpen();
      }
      setEdgeActive(false);
      setEdgeSettling(false);
      setEdgeX(0);
    }, SETTLE_MS);
  };

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (!isOpen || showQrModal) return;
    idleTimerRef.current = setTimeout(() => onClose(), AUTO_CLOSE_MS);
  }, [isOpen, showQrModal, onClose]);

  useEffect(() => {
    resetIdleTimer();
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [isOpen, showQrModal, resetIdleTimer]);

  useEffect(() => {
    if (!isOpen && !edgeActive) setOpenedByDrag(false);
  }, [isOpen, edgeActive]);

  const handleLogout = async () => {
    try {
      await signOut(auth);
      onClose();
      navigate("/acces");
    } catch (error) {
      console.error("Erreur déconnexion:", error);
    }
  };

  const navTo = (path) => {
    navigate(path);
    onClose();
  };

  const handleTrackingClick = () => {
    if (activeCourses.length === 1) navTo(`/tracking/${activeCourses[0].id}`);
    else setShowTrackList((v) => !v);
  };

  return (
    <>
      {/* Bouton d'accès (languette edge) avec couleur dynamique et pulsation si message non lu */}
      {!isOpen && (
        <div 
          className="edge-button" 
          onPointerDown={handleEdgeDown}
          onPointerMove={handleEdgeMove}
          onPointerUp={handleEdgeUp}
          onPointerCancel={handleEdgeUp}
          onClick={handleEdgeDoubleTapOrClick}
          style={{ 
            touchAction: "none",
            backgroundColor: hasUnread ? "#ef4444" : undefined,
            borderColor: hasUnread ? "#b91c1c" : undefined,
            boxShadow: hasUnread ? "0 0 15px rgba(239, 68, 68, 0.8)" : undefined
          }}
          title={hasUnread ? `Vous avez ${totalUnread} message(s) non lu(s)` : "Tirer pour ouvrir le menu"}
        >
          <div 
            className={`edge-indicator ${hasUnread ? "animate-pulse" : ""}`}
            style={{ backgroundColor: hasUnread ? "#ffffff" : undefined }}
          ></div>
        </div>
      )}

      {/* Panneau latéral */}
      {(isOpen || edgeActive) && (
        <div
          className="edge-overlay"
          onClick={isOpen && CLOSE_ON_OUTSIDE_CLICK ? onClose : undefined}
          onPointerDownCapture={resetIdleTimer}
          onTouchMoveCapture={resetIdleTimer}
          onWheelCapture={resetIdleTimer}
          style={
            isOpen && isDragging && dragOffset < 0
              ? {
                  background: `rgba(0,0,0,${0.6 * (1 + dragOffset / getPanelWidth())})`,
                  ...(openedByDrag ? { animation: "none" } : {}),
                }
              : edgeActive && !isOpen
              ? {
                  background: `rgba(0,0,0,${0.6 * Math.min(1, edgeX / getPanelWidth())})`,
                  backdropFilter: "none",
                  animation: "none",
                  transition: edgeSettling ? `background ${SETTLE_MS}ms ease` : "none",
                  pointerEvents: "none",
                }
              : openedByDrag
                ? { animation: "none" }
                : undefined
          }
        >
          <div 
            ref={menuRef} 
            className={`shadow-2xl edge-panel client-theme ${isDragging ? 'dragging' : ''}`}
            style={
              edgeActive && !isOpen
                ? {
                    transform: `translateX(calc(-100% + ${edgeX}px))`,
                    transition: edgeSettling ? `transform ${SETTLE_MS}ms ease` : "none",
                    animation: "none",
                  }
                : {
                    transform: `translateX(${dragOffset}px)`,
                    ...(openedByDrag ? { animation: "none" } : {}),
                  }
            }
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-3 mb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <div className="flex items-center justify-center w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-400">
                  <FaUser size={18} />
                </div>
                <span className="text-xs font-bold tracking-wider text-white uppercase">Menu Rapide</span>
              </div>
              <button onClick={onClose} className="p-1.5 rounded-lg bg-white/10 text-white hover:bg-white/20">
                <FaTimes size={16} />
              </button>
            </div>

            {/* BOUTON SOLDE & RECHARGEMENT */}
            <div 
              className="edge-option" 
              style={{ background: "rgba(16, 185, 129, 0.15)", border: "1px solid rgba(16, 185, 129, 0.3)" }} 
              onClick={() => navTo("/upload-recu")}
            >
              <FaWallet className="icon-emerald" />
              <div className="label-mini" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                <span style={{ fontSize: "8px", opacity: 0.8 }}>MON SOLDE</span>
                <span style={{ fontWeight: 900, color: "#10b981" }}>{clientSolde.toLocaleString()} F ⚡</span>
              </div>
            </div>

            {activeCourses.length > 0 && (
              <>
                <div
                  className="relative edge-option snt-option"
                  role="button"
                  tabIndex={0}
                  onClick={handleTrackingClick}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") handleTrackingClick(); }}
                >
                  <FaMapMarkedAlt className="snt-icon" />
                  <div className="label-mini">REVENIR AU TRACKING</div>
                  <span className="m-client-badge">{activeCourses.length}</span>
                  {activeCourses.length > 1 && (
                    <FaChevronDown className={`snt-chevron ${showTrackList ? "is-open" : ""}`} size={12} />
                  )}
                </div>

                {showTrackList && activeCourses.length > 1 && (
                  <div className="snt-list">
                    {activeCourses.map((c) => (
                      <div key={c.id} className="snt-item" role="button" tabIndex={0} onClick={() => navTo(`/tracking/${c.id}`)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") navTo(`/tracking/${c.id}`); }}>
                        <span className="snt-item-title">
                          #{c.id.slice(0, 5).toUpperCase()} · {c.destination || c.dropoffAddress || c.pickupAddress || "Commande"}
                        </span>
                        <span className="snt-item-status">{TRACK_STATUS_FR[c.status] || c.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            <div className="edge-option" onClick={() => navTo("/client-home")}>
              <FaHome className="icon-emerald" />
              <div className="label-mini">Accueil</div>
            </div>

            <div className="edge-option" onClick={() => navTo("/marketplace-full")}>
              <FaStore className="icon-emerald" />
              <div className="label-mini">LE MARCHÉ</div>
            </div>

            <div className="edge-option" onClick={() => navTo("/cart")}>
              <FaShoppingBag className="icon-emerald" />
              <div className="label-mini">MON PANIER</div>
            </div>

            <div className="relative edge-option" onClick={() => navTo("/mes-courses")}>
              {pendingDeliveries > 0 ? (
                <FaTruck className="icon-emerald animate-bounce" />
              ) : (
                <FaHistory className="icon-emerald" />
              )}
              <div className="label-mini">
                {pendingDeliveries > 0 ? "SUIVI EN COURS" : "MES COMMANDES"}
              </div>
              {pendingDeliveries > 0 && (
                <span className="m-client-badge">{pendingDeliveries}</span>
              )}
            </div>

            <div className="relative edge-option" onClick={() => navTo("/client/boite-de-reception")}>
              <FaInbox style={{ color: totalUnread > 0 ? "#ef4444" : undefined }} className={totalUnread > 0 ? "animate-pulse text-red-500" : "icon-emerald"} />
              <div className="label-mini" style={{ color: totalUnread > 0 ? "#ef4444" : undefined }}>MESSAGERIE</div>
              {totalUnread > 0 && (
                <span className="m-client-badge">{totalUnread}</span>
              )}
            </div>

            <div className="edge-option" onClick={() => navTo("/profil-client")}>
              <FaUser className="icon-emerald" />
              <div className="label-mini">MON PROFIL</div>
            </div>

            <div className="edge-option share-option-highlight" onClick={() => setShowQrModal(true)}>
              <FaQrcode className="icon-emerald" />
              <div className="label-mini">PARTAGER L'APP</div>
            </div>

            <div className="flex-1"></div>

            <div className="mt-4 edge-option logout-btn" onClick={handleLogout}>
              <FaSignOutAlt />
              <div className="label-mini">DÉCONNEXION</div>
            </div>
          </div>
        </div>
      )}

      {showQrModal && (
        <div className="side-menu-qr-overlay" onClick={() => setShowQrModal(false)}>
          <div className="side-menu-qr-content" onClick={(e) => e.stopPropagation()}>
            <button className="side-menu-qr-close" onClick={() => setShowQrModal(false)}>
              <FaTimes size={16} />
            </button>
            <div className="side-menu-qr-header">
              <h3>Partager Mambo</h3>
            </div>
            <div className="side-menu-qr-image-wrapper" style={{ display: "flex", justifyContent: "center", padding: "15px", background: "white", borderRadius: "12px" }}>
              <QRCodeSVG value={shareUrl} size={180} level={"H"} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
