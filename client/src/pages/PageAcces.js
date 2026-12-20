import React, { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { doc, updateDoc, collection, getDocs } from "firebase/firestore";
import { auth, db, messaging } from "../firebase";
import { onAuthStateChanged } from "firebase/auth";
import { getToken } from "firebase/messaging";
import ProductGrid from "./ProductGrid";

// Icons
import {
  Menu, MapPin, X, Home, ShoppingBag, LogOut, LogIn,
  UserCircle, Navigation, Search, Sparkles, ArrowRight, ChevronDown, ChevronUp, GripHorizontal,
  Download, Smartphone, CheckCircle2, Bell
} from "lucide-react";

// Assets originaux préservés
import clientIcon from "../assets/client-icon.png";
import coursierIcon from "../assets/coursier-icon.png";
import livreurIcon from "../assets/livreur-icon.png";
import vendeurIcon from "../assets/vendeur-icon.png";

import "./PageAcces.css";

const LOGO_PREMIUM = "/MAMBO PREMIUM.png";
const APK_DOWNLOAD_URL =
  process.env.REACT_APP_ANDROID_APK_URL || "/downloads/mambo.apk";
const APK_CONFIRM_KEY = "mambo_apk_installed_v1";

const isCapacitorNativeApp = () => {
  if (typeof window === "undefined") return false;
  return Boolean(window.Capacitor?.isNativePlatform?.());
};

const isTestBypassEnabled = () => {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.get("bypassApk") === "1";
};

export default function PageAcces() {
  const navigate = useNavigate();
  const isMounted = useRef(true);
  const adminTapResetTimer = useRef(null);

  const [currentUser, setCurrentUser] = useState(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [showUI, setShowUI] = useState(false);
  const [showLogo, setShowLogo] = useState(false);
  const [isSideNavOpen, setIsSideNavOpen] = useState(false);
  const [showGeoModal, setShowGeoModal] = useState(false);
  const [adminTapCount, setAdminTapCount] = useState(0);

  const isNativeApp = isCapacitorNativeApp();
  const [apkConfirmed, setApkConfirmed] = useState(() => {
    if (isTestBypassEnabled()) return true;
    try {
      return localStorage.getItem(APK_CONFIRM_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [downloadStarted, setDownloadStarted] = useState(false);

  // Modal bloquant sur le web tant que l'APK n'est pas confirmé
  const isApkGateActive = !isNativeApp && !apkConfirmed;

  // État pour gérer l'expansion du panneau collé en bas
  const [isPanelExpanded, setIsPanelExpanded] = useState(false);

  // Gestion du Drag / Glissement tactile et souris
  const dragStartY = useRef(null);
  const currentDragY = useRef(null);

  // État pour les produits du marché (ProductGrid)
  const [marketProducts, setMarketProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(true);

  const [userAddress, setUserAddress] = useState("Localisation...");
  const [isLocating, setIsLocating] = useState(false);
  const [destination, setDestination] = useState("");

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      if (adminTapResetTimer.current) {
        clearTimeout(adminTapResetTimer.current);
      }
    };
  }, []);

  // --- CHARGEMENT DES PRODUITS DE LA MARKETPLACE ---
  useEffect(() => {
    const fetchMarketProducts = async () => {
      try {
        const querySnapshot = await getDocs(collection(db, "products"));
        const items = [];
        querySnapshot.forEach((docSnap) => {
          items.push({ id: docSnap.id, ...docSnap.data() });
        });
        if (isMounted.current) {
          setMarketProducts(items);
          setLoadingProducts(false);
        }
      } catch (error) {
        console.error("Erreur chargement produits:", error);
        if (isMounted.current) setLoadingProducts(false);
      }
    };
    fetchMarketProducts();
  }, []);

  // --- NOTIFICATIONS (FCM + CAPACITOR) ---
  const registerFcmTokenIfLoggedIn = useCallback(async (user) => {
    const targetUser = user || auth.currentUser;
    if (!targetUser || !messaging) return;
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
      const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
      const token = await getToken(messaging, {
        vapidKey: process.env.REACT_APP_VAPID_KEY,
        serviceWorkerRegistration: registration
      });
      if (token && isMounted.current) {
        await updateDoc(doc(db, "users", targetUser.uid), {
          fcmToken: token,
          lastTokenUpdate: new Date().toISOString()
        });
      }
    } catch (error) {
      console.error("FCM Error:", error);
    }
  }, []);

  const requestNotificationPermission = useCallback(async (user) => {
    try {
      if (isCapacitorNativeApp()) {
        const PushNotifications = window.Capacitor?.Plugins?.PushNotifications;
        if (PushNotifications) {
          const current = await PushNotifications.checkPermissions();
          const status =
            current.receive === "granted"
              ? current
              : await PushNotifications.requestPermissions();
          if (status.receive === "granted") {
            await PushNotifications.register();
            return true;
          }
          return false;
        }
      }

      if (!("Notification" in window)) return false;
      const permission =
        Notification.permission === "granted"
          ? "granted"
          : await Notification.requestPermission();

      if (permission === "granted") {
        await registerFcmTokenIfLoggedIn(user);
        return true;
      }
      return false;
    } catch (error) {
      console.error("Notification permission error:", error);
      return false;
    }
  }, [registerFcmTokenIfLoggedIn]);

  // --- GÉO-LOCALISATION ---
  const getAddressFromCoords = useCallback(async (lat, lon) => {
    if (!isMounted.current) return;
    setIsLocating(true);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1`);
      const data = await res.json();
      if (data && data.address && isMounted.current) {
        const a = data.address;
        const localite = a.village || a.suburb || a.town || "";
        const commune = a.city || "Abidjan";
        setUserAddress(localite ? `${localite}, ${commune}` : `${commune}, Côte d'Ivoire`);
      }
    } catch (error) {
      if (isMounted.current) setUserAddress("Abidjan, Côte d'Ivoire");
    } finally {
      if (isMounted.current) setIsLocating(false);
    }
  }, []);

  const triggerGeolocationFetch = useCallback(() => {
    if (!navigator.geolocation) {
      setUserAddress("Abidjan, Côte d'Ivoire");
      return;
    }
    if (isMounted.current) setIsLocating(true);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        localStorage.setItem("lastCoords", JSON.stringify({ latitude, longitude }));
        getAddressFromCoords(latitude, longitude);
      },
      () => {
        const cached = localStorage.getItem("lastCoords");
        if (cached) {
          const { latitude, longitude } = JSON.parse(cached);
          getAddressFromCoords(latitude, longitude);
        } else {
          if (isMounted.current) {
            setUserAddress("Abidjan, Côte d'Ivoire");
            setIsLocating(false);
          }
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }, [getAddressFromCoords]);

  const activatePermissions = useCallback(async () => {
    setShowGeoModal(false);
    try {
      localStorage.setItem("geoAsked", "true");
      localStorage.setItem("notifAsked", "true");
    } catch {
      // Ignore storage quota errors
    }
    triggerGeolocationFetch();
    await requestNotificationPermission(currentUser);
  }, [currentUser, requestNotificationPermission, triggerGeolocationFetch]);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (isMounted.current) {
        setCurrentUser(user);
        setIsAuthChecking(false);
        if (user && "Notification" in window && Notification.permission === "granted") {
          registerFcmTokenIfLoggedIn(user);
        }
      }
    });

    const uiTimer = setTimeout(() => {
      if (!isMounted.current) return;
      setShowUI(true);
      if (isApkGateActive) return;

      const hasGeoBeenAsked = localStorage.getItem("geoAsked") === "true";
      const hasNotifBeenAsked = localStorage.getItem("notifAsked") === "true";
      const notifAlreadyGranted =
        typeof Notification !== "undefined" && Notification.permission === "granted";

      if (hasGeoBeenAsked) {
        triggerGeolocationFetch();
      }
      if (hasNotifBeenAsked && notifAlreadyGranted) {
        registerFcmTokenIfLoggedIn(auth.currentUser);
      }

      if (!hasGeoBeenAsked || (!hasNotifBeenAsked && !notifAlreadyGranted)) {
        setShowGeoModal(true);
      }
    }, 2000);

    const logoTimer = setTimeout(() => {
      if (isMounted.current) setShowLogo(true);
    }, 2100);

    return () => { unsubAuth(); clearTimeout(uiTimer); clearTimeout(logoTimer); };
  }, [registerFcmTokenIfLoggedIn, triggerGeolocationFetch, isApkGateActive]);

  // --- GESTION DU DRAG PROGRESSIF (GLISSEMENT DU PANNEAU) ---
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const handleTouchStart = (e) => {
    if (isApkGateActive) return;
    dragStartY.current = e.touches[0].clientY;
    setIsDragging(true);
  };

  const handleTouchMove = (e) => {
    if (isApkGateActive || dragStartY.current === null) return;
    currentDragY.current = e.touches[0].clientY;
    const diff = currentDragY.current - dragStartY.current;

    if (!isPanelExpanded && diff < 0) {
      setDragOffset(diff);
    } else if (isPanelExpanded && diff > 0) {
      setDragOffset(diff);
    } else {
      setDragOffset(diff / 2);
    }
  };

  const handleTouchEnd = () => {
    if (isApkGateActive) return;
    if (dragStartY.current !== null && currentDragY.current !== null) {
      const diff = dragStartY.current - currentDragY.current;
      if (diff > 80) {
        setIsPanelExpanded(true);
      } else if (diff < -60) {
        setIsPanelExpanded(false);
      }
    }
    dragStartY.current = null;
    currentDragY.current = null;
    setDragOffset(0);
    setIsDragging(false);
  };

  const handleMouseDown = (e) => {
    if (isApkGateActive) return;
    dragStartY.current = e.clientY;
    setIsDragging(true);

    const onMouseMove = (moveEvent) => {
      currentDragY.current = moveEvent.clientY;
      const diff = currentDragY.current - dragStartY.current;
      if (!isPanelExpanded && diff < 0) {
        setDragOffset(diff);
      } else if (isPanelExpanded && diff > 0) {
        setDragOffset(diff);
      } else {
        setDragOffset(diff / 2);
      }
    };

    const onMouseUp = (upEvent) => {
      if (dragStartY.current !== null && currentDragY.current !== null) {
        const diff = dragStartY.current - upEvent.clientY;
        if (diff > 80) setIsPanelExpanded(true);
        else if (diff < -60) setIsPanelExpanded(false);
      }
      dragStartY.current = null;
      currentDragY.current = null;
      setDragOffset(0);
      setIsDragging(false);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const guardNavigation = (target, state) => {
    if (isApkGateActive) return;
    if (state) {
      navigate(target, { state });
    } else {
      navigate(target);
    }
  };

  const handleQuickSearch = (e) => {
    if (isApkGateActive) return;
    if (e.key === "Enter" || e.type === "click") {
      if (!destination.trim()) return;
      navigate(currentUser ? "/client-home" : "/login-client", { state: { targetDestination: destination } });
    }
  };

  const goToMarket = () => {
    if (isApkGateActive) return;
    navigate(currentUser ? "/marketplace-full" : "/login-marketplace");
  };

  const handleConfirmApkInstalled = () => {
    try {
      localStorage.setItem(APK_CONFIRM_KEY, "true");
    } catch {
      // Ignore storage quota errors
    }
    setApkConfirmed(true);
    const hasGeoBeenAsked = localStorage.getItem("geoAsked") === "true";
    const hasNotifBeenAsked = localStorage.getItem("notifAsked") === "true";
    if (!hasGeoBeenAsked || !hasNotifBeenAsked) {
      setShowGeoModal(true);
    } else {
      triggerGeolocationFetch();
    }
  };

  const handleLogoTap = () => {
    if (adminTapResetTimer.current) {
      clearTimeout(adminTapResetTimer.current);
    }

    const nextCount = adminTapCount + 1;
    if (nextCount >= 6) {
      setAdminTapCount(0);
      navigate("/admin-login");
      return;
    }

    setAdminTapCount(nextCount);
    adminTapResetTimer.current = setTimeout(() => {
      if (isMounted.current) {
        setAdminTapCount(0);
      }
    }, 2000);
  };

  if (isAuthChecking) return null;

  return (
    <div className={`acces-page ${isPanelExpanded ? "panel-expanded" : ""}`}>
      {/* Side Navigation */}
      <div className={`side-nav-overlay ${isSideNavOpen ? "visible" : ""}`} onClick={() => setIsSideNavOpen(false)}></div>
      <div className={`side-nav ${isSideNavOpen ? "open" : ""}`}>
        <div className="side-nav-profile-header">
          <button className="close-nav-btn" onClick={() => setIsSideNavOpen(false)}><X size={20} /></button>
          {currentUser ? (
            <div className="user-profile-data">
              <div className="user-avatar-container">
                {currentUser.photoURL ? <img src={currentUser.photoURL} alt="Profil" className="user-img-main" /> : <div className="user-initial-avatar">{currentUser.displayName?.charAt(0) || "U"}</div>}
              </div>
              <div className="user-details"><span className="user-full-name">{currentUser.displayName || "Utilisateur"}</span></div>
            </div>
          ) : (
            <div className="guest-profile-data">
              <div className="guest-avatar"><UserCircle size={50} color="#666" /></div>
              <div className="user-details"><span className="user-full-name">Mode Invité</span></div>
            </div>
          )}
        </div>
        <div className="side-nav-links">
          <button onClick={() => { setIsSideNavOpen(false); guardNavigation("/"); }}><Home size={22} /> Accueil</button>
          <button onClick={() => { setIsSideNavOpen(false); goToMarket(); }}><ShoppingBag size={22} /> Le Marché</button>
          <div className="side-nav-divider"></div>
          {currentUser ? (
            <button className="logout-btn-premium" onClick={() => { setIsSideNavOpen(false); auth.signOut(); }}><LogOut size={20} /> Déconnexion</button>
          ) : (
            <button className="login-nav-btn-premium" onClick={() => { setIsSideNavOpen(false); guardNavigation("/login-marketplace"); }}><LogIn size={20} /> Connexion</button>
          )}
        </div>
      </div>

      <header className="mambo-header-badge">
        <div className="header-identity-block">
          <img src={LOGO_PREMIUM} alt="MAMBO" className="header-logo-img" onClick={handleLogoTap} style={{ opacity: showLogo ? 1 : 0 }} />
          <div className={`location-badge ${showUI ? "visible" : ""}`}>
            {isLocating ? <Navigation size={10} className="spinner-geo" /> : <MapPin size={10} />}
            <span>{userAddress}</span>
          </div>
        </div>
        <button
          className={`menu-trigger-btn ${showUI ? "visible" : ""}`}
          disabled={isApkGateActive}
          onClick={() => !isApkGateActive && setIsSideNavOpen(true)}
        >
          <Menu size={32} />
        </button>
      </header>

      <section className={`fixed-selection-zone ${showUI ? "fade-in" : ""}`}>
        {/* --- MISE EN AVANT DE LA MARKETPLACE --- */}
        <div className="market-hero-banner" onClick={goToMarket}>
          <div className="market-hero-glow"></div>
          <div className="market-hero-content">
            <div className="market-hero-badge">
              <Sparkles size={14} /> Marketplace Officielle
            </div>
            <h2>Commandez &amp; Faites-vous livrer</h2>
            <p>Explorez les meilleures boutiques, restos et articles directement chez vous.</p>
          </div>
          <div className="market-hero-action">
            <span className="market-cta-text">Explorer</span>
            <div className="market-cta-icon">
              <ArrowRight size={18} />
            </div>
          </div>
        </div>

        {/* --- 4 BLOCS D'ESPACES --- */}
        <h1 className="acces-title">Choisissez votre espace</h1>

        <div className="acces-grid-container">
          <div className="acces-btn" onClick={() => guardNavigation(currentUser ? "/client-home" : "/login-client")}>
            <div className="icon-container"><img src={clientIcon} alt="Client" /></div>
            <span className="acces-label">Livraison</span>
          </div>
          <div className="acces-btn" onClick={() => guardNavigation("/login-coursier")}>
            <div className="icon-container"><img src={coursierIcon} alt="Coursier" /></div>
            <span className="acces-label">Coursiers</span>
          </div>
          <div className="acces-btn" onClick={() => guardNavigation("/login-livreur/abidjan")}>
            <div className="icon-container"><img src={livreurIcon} alt="Livreur" /></div>
            <span className="acces-label">Livreurs</span>
          </div>
          <div className="acces-btn" onClick={() => guardNavigation("/vendeur-login")}>
            <div className="icon-container"><img src={vendeurIcon} alt="Boutique" /></div>
            <span className="acces-label">Vendeurs</span>
          </div>
        </div>

        {/* --- BARRE DE RECHERCHE --- */}
        <div className="quick-search-container">
          <div className="quick-search-wrapper">
            <Search size={18} className="search-icon" />

            <input
              className="quick-search-input"
              type="text"
              placeholder="Où livrer ?"
              value={destination}
              disabled={isApkGateActive}
              onChange={(e) => setDestination(e.target.value)}
              onKeyDown={handleQuickSearch}
            />

            <button
              className="search-confirm-btn"
              disabled={isApkGateActive}
              onClick={handleQuickSearch}
            >
              Rechercher
            </button>
          </div>
        </div>
      </section>

      {/* --- PANNEAU COLLÉ AU BAS DE LA PAGE (LIMITÉ AUX 3/4) --- */}
      <div
        className={`bottom-retractable-panel ${isPanelExpanded ? "expanded" : "collapsed"} ${isDragging ? "is-dragging" : ""}`}
        style={{
          transform: isDragging
            ? `translateY(calc(${isPanelExpanded ? "60vh" : "calc(100% - 80px)"} + ${dragOffset}px))`
            : undefined
        }}
      >
        <div
          className="panel-toggle-bar"
          onClick={() => {
            if (!isApkGateActive && !isDragging) setIsPanelExpanded(!isPanelExpanded);
          }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onMouseDown={handleMouseDown}
        >
          <div className="panel-drag-indicator">
            <GripHorizontal size={20} />
          </div>
          <span className="panel-toggle-title">Le Marché</span>
          <div className="panel-toggle-icon">
            {isPanelExpanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
          </div>
        </div>

        <div className="panel-inner-content">
          <div className="productgrid-premium-header">
            <div className="header-badge-pulse"></div>
            <h2>Découvrez nos articles &amp; boutiques</h2>
            <p>Parcourez les catégories et faites vos choix en un clin d&apos;œil</p>
          </div>

          {loadingProducts ? (
            <div className="panel-loading">Chargement des produits du marché...</div>
          ) : (
            <ProductGrid products={marketProducts} groupByCategory={true} />
          )}
        </div>
      </div>

      {/* --- MODAL BLOQUANT D'INSTALLATION APK (WEB UNIQUEMENT) --- */}
      {isApkGateActive && (
        <div className="geo-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="apk-gate-title">
          <div className="geo-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="geo-modal-icons">
              <div className="icon-circle"><Smartphone className="w-5 h-5" /></div>
            </div>
            <h3 id="apk-gate-title">Installation requise</h3>
            <p>
              Pour commander ou utiliser vos espaces sur Android, installez l&apos;application
              officielle <strong>Mambo</strong>.
            </p>
            <p style={{ fontSize: "0.85rem", opacity: 0.85 }}>
              1. Téléchargez le fichier <code>.apk</code>.<br />
              2. Autorisez l&apos;installation depuis votre navigateur si demandé.<br />
              3. Ouvrez Mambo ou confirmez l&apos;installation ci-dessous.
            </p>
            <div className="geo-modal-actions" style={{ flexDirection: "column", gap: "10px" }}>
              <a
                className="geo-btn-confirm"
                href={APK_DOWNLOAD_URL}
                download="mambo.apk"
                rel="noopener noreferrer"
                onClick={() => setDownloadStarted(true)}
                style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px", textDecoration: "none" }}
              >
                <Download size={16} /> Télécharger Mambo (.apk)
              </a>
              <button
                type="button"
                className="geo-btn-cancel"
                disabled={!downloadStarted}
                onClick={handleConfirmApkInstalled}
                style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px", opacity: downloadStarted ? 1 : 0.5 }}
              >
                <CheckCircle2 size={16} /> J&apos;ai installé l&apos;application
              </button>
            </div>
          </div>
        </div>
      )}

      {!isApkGateActive && showGeoModal && (
        <div className="geo-modal-overlay" onClick={() => setShowGeoModal(false)}>
          <div className="geo-modal-content" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="geo-modal-icons">
              <div className="icon-circle"><MapPin className="w-5 h-5" /></div>
              <div className="icon-circle"><Bell className="w-5 h-5" /></div>
            </div>
            <h3>Localisation &amp; notifications</h3>
            <p>
              Mambo utilise votre <strong>localisation</strong> pour le suivi en temps réel et vos{" "}
              <strong>notifications</strong> pour les alertes de commande et de livraison.
            </p>
            <div className="geo-modal-actions">
              <button
                className="geo-btn-cancel"
                onClick={() => {
                  try {
                    localStorage.setItem("geoAsked", "true");
                    localStorage.setItem("notifAsked", "true");
                  } catch {
                    // Ignore storage quota errors
                  }
                  setShowGeoModal(false);
                }}
              >
                Plus tard
              </button>
              <button className="geo-btn-confirm" onClick={activatePermissions}>J&apos;accepte</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}