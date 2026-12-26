import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { PushNotifications } from "@capacitor/push-notifications";
import { StatusBar, Style } from "@capacitor/status-bar";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { getToken } from "firebase/messaging";
import { useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import ProtectedRoute from "./components/ProtectedRoute";
import { auth, db, messaging } from "./firebase";
import CGUModal from "./pages/CGUModal";

import { CartProvider } from "./Context/CartContext";
import CartCourseWeb from "./pages/CartCourseWeb";
import PrivacyPolicy from "./pages/PrivacyPolicy";

import AdminFraudDashboard from "./components/AdminFraudDashboard";
import MesCourses from "./components/MesCourses";
import ProfilClient from "./components/ProfilClient";

import AdminHome from "./pages/AdminHome";
import AdminLogin from "./pages/AdminLogin";
import AdminProofs from "./pages/AdminProofs";
import AssignationAutomatique from "./pages/AssignationAutomatique";
import AssignationCoursier from "./pages/AssignationCoursier";
import CartPage from "./pages/CartPage";
import ClientHome from "./pages/ClientHome";
import ConfirmationMarket from "./pages/Confirmation";
import EspaceCoursier from "./pages/EspaceCoursier";
import ForceOfflineEmergency from "./pages/ForceOfflineEmergency";
import GestionClients from "./pages/GestionClients";
import GestionConnexions from "./pages/GestionConnexions";
import GestionJetons from "./pages/GestionJetons";
import GestionLivreurs from "./pages/GestionLivreurs";
import GpsDiagnostic from "./pages/GpsDiagnostic";
import HistoriqueGains from "./pages/HistoriqueGains";
import ImmobilierPage from "./pages/ImmobilierPage";
import InscriptionLivreurSecteurs from "./pages/InscriptionLivreurSecteurs";
import LegalPage from "./pages/LegalPages";
import LivreurExterne from "./pages/LivreurHome";
import LoginClient from "./pages/LoginClient";
import LoginCoursier from "./pages/LoginCoursier";
import LoginLivreurSecteurs from "./pages/LoginLivreurSecteurs";
import LoginMarketplace from "./pages/LoginMarketplace";
import MarketplaceFull from "./pages/MarketplaceFull";
import MigrationGPS from "./pages/MigrationGps";
import PageAcces from "./pages/PageAcces";
import PageConfirmation from "./pages/PageConfirmation";
import PageInscriptionClient from "./pages/PageInscriptionClient";
import PageInscriptionCoursier from "./pages/PageInscriptionCoursier";
import ProductDetails from "./pages/ProductDetails";
import PayerCommission from "./pages/PayerCommission";

import PrintableQrPage from "./pages/PrintableQrPage";
import ProfilLivreur from "./pages/ProfilLivreur";
import ReservationMemni from "./pages/ReservationMemni";
import RestoPage from "./pages/RestoPage";
import Sante from "./pages/Sante";
import FastFoodPage from "./pages/FastFoodPage";
import StorePage from "./pages/StorePage";
import SuccessPage from "./pages/SuccessPage";
import SupermarketPage from "./pages/SupermarketPage";
import Tracking from "./pages/Tracking";
import UploadRecu from "./pages/UploadRecu";
import VehiculePage from "./pages/VehiculePage";
import VendeurDashboard from "./pages/VendeurDashboard";
import VendeurLogin from "./pages/VendeurLogin";
import VendeurSignup from "./pages/VendeurSignup";
import Dedomagement from "./pages/Dedomagement";
import Negociation from "./pages/Negociation";

import PayerVendeur from "./components/PayerVendeur";
import ClientInbox from "./components/ClientInbox";
import LivreurInbox from "./components/LivreurInbox";
import VendeurInbox from "./components/VendeurInbox";
import AdminInbox from "./components/AdminInbox";

const EXTERNAL_ROLES = ["livreur-externe"];

export default function App() {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState("loading");
  const [userZone, setUserZone] = useState("");
  const [loading, setLoading] = useState(true);

  // Configuration native StatusBar (évite le chevauchement de la barre système sur le logo Mambo)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const configureStatusBar = async () => {
      try {
        await StatusBar.setOverlaysWebView({ overlay: false });
        await StatusBar.setBackgroundColor({ color: "#FFFFFF" });
        await StatusBar.setStyle({ style: Style.Light });
      } catch (err) {
        console.warn("⚠️ StatusBar non configurée:", err);
      }
    };

    configureStatusBar();
  }, []);

  const setupNotifications = useCallback(async (userId) => {
    if (!userId) return;

    // Cas 1 : Application native Android (Capacitor)
    if (Capacitor.isNativePlatform()) {
      try {
        const localPerm = await LocalNotifications.checkPermissions();
        if (localPerm.display !== "granted") {
          await LocalNotifications.requestPermissions();
        }
      } catch (err) {
        console.warn("⚠️ Permission notifications locales refusée/indisponible:", err);
      }

      try {
        let permStatus = await PushNotifications.checkPermissions();
        if (permStatus.receive === "prompt") {
          permStatus = await PushNotifications.requestPermissions();
        }
        if (permStatus.receive !== "granted") return;

        await PushNotifications.removeAllListeners();

        PushNotifications.addListener("registration", async (token) => {
          if (token?.value) {
            await updateDoc(doc(db, "users", userId), {
              fcmToken: token.value,
              nativePlatform: Capacitor.getPlatform(),
              notificationsEnabled: true,
              lastTokenUpdate: serverTimestamp(),
            }).catch(() => {});
          }
        });

        PushNotifications.addListener("registrationError", (error) => {
          console.warn("⚠️ Erreur enregistrement Push natif:", error);
        });

        PushNotifications.addListener("pushNotificationReceived", async (notification) => {
          // Affiche une notification locale visible si l'app est ouverte au premier plan
          try {
            await LocalNotifications.schedule({
              notifications: [
                {
                  title: notification.title || "Mambo",
                  body: notification.body || "Nouvelle mise à jour sur votre commande",
                  id: Math.floor(Math.random() * 100000),
                  extra: notification.data || {},
                },
              ],
            });
          } catch {
            // Ignorer si la planification locale échoue
          }
        });

        await PushNotifications.register();
      } catch (err) {
        console.warn("⚠️ PushNotifications natif non configuré:", err);
      }
      return;
    }

    // Cas 2 : Navigateur Web classique
    if (!messaging) return;
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return;
      const reg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
      const token = await getToken(messaging, {
        vapidKey: "BDE5b26fkUCHbCy7IzjX30eDjJpfQev7GWOrKc6yJxUV48L0XInKEd2urQwzuqUgjQ5UAfP9EcvZ3gtXYI52oII",
        serviceWorkerRegistration: reg,
      });
      if (token) {
        await updateDoc(doc(db, "users", userId), {
          fcmToken: token,
          notificationsEnabled: true,
          lastTokenUpdate: serverTimestamp(),
        }).catch(() => {});
      }
    } catch {
      console.warn("⚠️ FCM non configuré");
    }
  }, []);

  // Gestion dynamique des badges de l'application sur l'écran d'accueil (Web uniquement)
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;

    if (!user) {
      if ("clearAppBadge" in navigator) {
        navigator.clearAppBadge().catch(() => {});
      }
      return;
    }

    const q = query(
      collection(db, "inAppMessages"),
      where("receiverId", "==", user.uid),
      where("read", "==", false)
    );

    const unsubscribeBadge = onSnapshot(q, (snapshot) => {
      const unreadCount = snapshot.size;

      if ("setAppBadge" in navigator) {
        if (unreadCount > 0) {
          navigator.setAppBadge(unreadCount).catch((err) => {
            console.warn("Erreur mise à jour badge:", err);
          });
        } else {
          navigator.clearAppBadge().catch((err) => {
            console.warn("Erreur effacement badge:", err);
          });
        }
      }
    });

    return () => unsubscribeBadge();
  }, [user]);

  useEffect(() => {
    let unsubscribeRole = null;
    let isSubscribed = true;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubscribeRole) {
        unsubscribeRole();
        unsubscribeRole = null;
      }

      if (firebaseUser) {
        // Évite la redirection vers /acces : tant que le rôle n'est pas lu dans Firestore,
        // on affiche le chargement au lieu de laisser le rôle « guest » de la session précédente.
        setRole("loading");
        setLoading(true);
        setUser(firebaseUser);
        setupNotifications(firebaseUser.uid);

        if (isSubscribed) {
          unsubscribeRole = onSnapshot(
            doc(db, "users", firebaseUser.uid),
            (docSnap) => {
              if (!isSubscribed) return;
              if (docSnap.exists()) {
                const d = docSnap.data();
                if (d.banned) {
                  signOut(auth);
                  setRole("guest");
                  setUserZone("");
                } else {
                  setRole(d.role?.toLowerCase().trim() || "client");
                  setUserZone(d.sectorZone || d.zone || "");
                }
              } else {
                setRole("client");
                setUserZone("");
              }
              setLoading(false);
            },
            (error) => {
              console.warn("Erreur snapshot utilisateur :", error);
              if (!isSubscribed) return;
              setRole("client");
              setUserZone("");
              setLoading(false);
            }
          );
        }
      } else {
        setUser(null);
        setRole("guest");
        setUserZone("");
        setLoading(false);
      }
    });

    return () => {
      isSubscribed = false;
      unsubAuth();
      if (unsubscribeRole) unsubscribeRole();
    };
  }, [setupNotifications]);

  const rootRedirect = () => {
    if (!user) return <Navigate to="/acces" replace />;

    const currentRole = (role || "").toLowerCase().trim();

    if (currentRole === "admin") return <Navigate to="/admin-home" replace />;
    if (currentRole === "livreur") return <Navigate to="/livreur-home" replace />;
    if (currentRole === "vendeur") return <Navigate to="/vendeur-dashboard" replace />;
    if (currentRole === "coursier") return <Navigate to="/espace-coursier" replace />;

    if (EXTERNAL_ROLES.includes(currentRole)) {
      const zone = userZone || "default";
      return <Navigate to={`/livreur-secteur/${zone}`} replace />;
    }

    return <Navigate to="/client-home" replace />;
  };

  if (loading || role === "loading") {
    return (
      <div className="fixed inset-0 z-[3000] flex flex-col items-center justify-center bg-white/90 backdrop-blur-sm transition-all duration-300">
        <div className="loader" style={{ position: "relative", width: "100px", height: "100px" }}>
          <div className="item1"></div>
          <div className="item2"></div>
          <div className="item3"></div>
        </div>
        <p className="mt-16 text-xs font-bold tracking-widest uppercase text-slate-500">
          Chargement de votre session...
        </p>
      </div>
    );
  }

  return (
    <CartProvider>
      <div className="min-h-screen antialiased bg-slate-50 text-slate-800">
        <ToastContainer position="top-center" autoClose={3500} limit={1} closeButton={false} />

        <Routes>
          <Route path="/" element={rootRedirect()} />

          {/* Auth */}
          <Route path="/acces" element={<PageAcces />} />
          <Route path="/login-client" element={<LoginClient />} />
          <Route path="/login-marketplace" element={<LoginMarketplace />} />
          <Route path="/login-livreur/:zone" element={<LoginLivreurSecteurs />} />
          <Route path="/login-livreur" element={<LoginLivreurSecteurs />} />
          <Route path="/login-coursier" element={<LoginCoursier />} />
          <Route path="/admin-login" element={<AdminLogin />} />
          <Route path="/vendeur-login" element={<VendeurLogin />} />
          <Route path="/vendeur-signup" element={<VendeurSignup />} />
          <Route path="/inscription-client" element={<PageInscriptionClient />} />
          <Route path="/inscription-coursier" element={<PageInscriptionCoursier />} />
          <Route path="/register-livreur/:zone" element={<InscriptionLivreurSecteurs />} />
          <Route path="/register-livreur" element={<InscriptionLivreurSecteurs />} />

          {/* Client & Services */}
          <Route
            path="/client-home"
            element={
              <ProtectedRoute
                allow={["client", "admin", "vendeur", "coursier", "guest"]}
                userRole={role}
                userZone={userZone}
              >
                <ClientHome />
              </ProtectedRoute>
            }
          />

          <Route
            path="/reservation-memni"
            element={
              <ProtectedRoute
                allow={["client", "admin", "vendeur", "coursier", "guest"]}
                userRole={role}
                userZone={userZone}
              >
                <ReservationMemni />
              </ProtectedRoute>
            }
          />

          <Route
            path="/marketplace"
            element={
              <ProtectedRoute
                allow={["client", "livreur", "livreur-externe", "admin", "vendeur", "guest"]}
                userRole={role}
                userZone={userZone}
              >
                <MarketplaceFull />
              </ProtectedRoute>
            }
          />
          <Route
            path="/marketplace-full"
            element={
              <ProtectedRoute
                allow={["client", "livreur", "livreur-externe", "admin", "vendeur", "guest"]}
                userRole={role}
                userZone={userZone}
              >
                <MarketplaceFull />
              </ProtectedRoute>
            }
          />

          <Route path="/product/:id" element={<ProductDetails />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/dedomagement" element={<Dedomagement />} />
          <Route path="/negociation" element={<Negociation />} />

          <Route path="/store" element={<StorePage />} />
          <Route path="/store/:vendorId" element={<StorePage />} />
          <Route path="/store/:vendorId/:productId" element={<StorePage />} />

          <Route
            path="/supermarket"
            element={
              <ProtectedRoute allow={["client", "admin"]} userRole={role} userZone={userZone}>
                <SupermarketPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/resto"
            element={
              <ProtectedRoute allow={["client", "admin"]} userRole={role} userZone={userZone}>
                <RestoPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/fast-food"
            element={
              <ProtectedRoute allow={["client", "admin"]} userRole={role} userZone={userZone}>
                <FastFoodPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/sante"
            element={
              <ProtectedRoute allow={["client", "admin"]} userRole={role} userZone={userZone}>
                <Sante />
              </ProtectedRoute>
            }
          />
          <Route
            path="/vtc"
            element={
              <ProtectedRoute allow={["client", "admin"]} userRole={role} userZone={userZone}>
                <VehiculePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/immobilier"
            element={
              <ProtectedRoute allow={["client", "admin"]} userRole={role} userZone={userZone}>
                <ImmobilierPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/vehicule"
            element={
              <ProtectedRoute allow={["client", "admin"]} userRole={role} userZone={userZone}>
                <VehiculePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/mes-courses"
            element={
              <ProtectedRoute allow={["client", "admin"]} userRole={role} userZone={userZone}>
                <MesCourses />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profil-client"
            element={
              <ProtectedRoute allow={["client", "admin"]} userRole={role} userZone={userZone}>
                <ProfilClient />
              </ProtectedRoute>
            }
          />

          <Route path="/privacy-policy" element={<PrivacyPolicy />} />

          {/* Confirmations & Suivi */}
          <Route path="/confirmation" element={<PageConfirmation />} />
          <Route path="/page-confirmation" element={<PageConfirmation />} />
          <Route path="/tracking/:id" element={<Tracking />} />
          <Route path="/success" element={<SuccessPage />} />
          <Route path="/confirmation-market" element={<ConfirmationMarket />} />
          <Route path="/cart-course/:orderId" element={<CartCourseWeb />} />

          {/* Paiement commission */}
          <Route path="/payer-commission" element={<PayerCommission />} />

          {/* Livreurs / Coursiers */}
          <Route
            path="/espace-coursier"
            element={
              <ProtectedRoute allow={["coursier", "admin"]} userRole={role} userZone={userZone}>
                <EspaceCoursier />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profil-livreur"
            element={
              <ProtectedRoute
                allow={["livreur", "livreur-externe", "coursier", "admin"]}
                userRole={role}
                userZone={userZone}
              >
                <ProfilLivreur />
              </ProtectedRoute>
            }
          />
          <Route
            path="/upload-recu"
            element={
              <ProtectedRoute
                allow={["client", "livreur", "livreur-externe", "coursier", "vendeur", "admin"]}
                userRole={role}
                userZone={userZone}
              >
                <UploadRecu />
              </ProtectedRoute>
            }
          />
          <Route
            path="/livreur-home"
            element={
              <ProtectedRoute allow={["livreur", "admin"]} userRole={role} userZone={userZone}>
                <LivreurExterne />
              </ProtectedRoute>
            }
          />
          <Route
            path="/livreur-secteur/:zone"
            element={
              <ProtectedRoute allow={["livreur-externe", "admin"]} userRole={role} userZone={userZone}>
                <LivreurExterne />
              </ProtectedRoute>
            }
          />

          {/* Vendeur */}
          <Route
            path="/vendeur-dashboard"
            element={
              <ProtectedRoute allow={["vendeur", "admin"]} userRole={role} userZone={userZone}>
                <VendeurDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/historique-gains"
            element={
              <ProtectedRoute
                allow={["livreur", "livreur-externe", "coursier", "admin"]}
                userRole={role}
                userZone={userZone}
              >
                <HistoriqueGains />
              </ProtectedRoute>
            }
          />

          {/* Admin */}
          <Route
            path="/assignation-automatique/:orderId"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <AssignationAutomatique />
              </ProtectedRoute>
            }
          />
          <Route
            path="/assignation-coursier/:orderId"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <AssignationCoursier />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin-home"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <AdminHome />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/print-qr"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <PrintableQrPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/gestion-livreurs"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <GestionLivreurs />
              </ProtectedRoute>
            }
          />
          <Route
            path="/gestion-clients"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <GestionClients />
              </ProtectedRoute>
            }
          />
          <Route
            path="/gestion-jetons"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <GestionJetons />
              </ProtectedRoute>
            }
          />
          <Route
            path="/gestion-connexions"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <GestionConnexions />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin-frauds"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <AdminFraudDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin-proofs"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <AdminProofs />
              </ProtectedRoute>
            }
          />

          {/* Messageries */}
          <Route
            path="/admin/inbox"
            element={
              <ProtectedRoute allow={["admin"]} userRole={role} userZone={userZone}>
                <AdminInbox />
              </ProtectedRoute>
            }
          />

          {/* Paiement Vendeur */}
          <Route path="/payer-vendeur" element={<PayerVendeur />} />
          <Route path="/payer-vendeur/:vendeurId" element={<PayerVendeur />} />

          <Route
            path="/client/boite-de-reception"
            element={
              <ProtectedRoute
                allow={["client", "admin", "vendeur", "coursier", "guest"]}
                userRole={role}
                userZone={userZone}
              >
                <ClientInbox />
              </ProtectedRoute>
            }
          />
          <Route path="/livreur/inbox" element={<LivreurInbox currentUser={user} />} />
          <Route path="/vendeur/inbox" element={<VendeurInbox currentUser={user} />} />

          <Route path="/cgu" element={<LegalPage docKey="terms" />} />
          <Route path="/confidentialite" element={<LegalPage docKey="privacy" />} />
          <Route path="/annulation-remboursement" element={<LegalPage docKey="refunds" />} />
          <Route path="/conditions-livreur" element={<LegalPage docKey="courier" />} />
          <Route path="/conditions-vendeur" element={<LegalPage docKey="seller" />} />
          <Route path="/mentions-legales" element={<LegalPage docKey="notice" />} />

          {/* Outils */}
          <Route path="/cgu-modal" element={<CGUModal />} />
          <Route path="/gps-diagnostic" element={<GpsDiagnostic />} />
          <Route path="/migration-gps" element={<MigrationGPS />} />
          <Route path="/emergency-offline" element={<ForceOfflineEmergency />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </CartProvider>
  );
}