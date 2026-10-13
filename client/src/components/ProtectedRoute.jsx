import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";

export default function ProtectedRoute({ children, allow = [], userRole, userZone }) {
  const location = useLocation();

  // 1. Attente stricte tant que le rôle n'est pas complètement stabilisé
  if (userRole === null || userRole === undefined || userRole === "loading") {
    return (
      <div className="shield-loader">
        <Loader2 className="animate-spin" size={40} color="#10b981" />
        <p>VÉRIFICATION EN COURS...</p>
        <style>{`
          .shield-loader { height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #0f172a; color: #64748b; }
          .shield-loader p { margin-top: 15px; font-size: 10px; letter-spacing: 4px; font-weight: 900; }
          .animate-spin { animation: spin 1s linear infinite; }
          @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        `}</style>
      </div>
    );
  }

  const cleanRole = userRole.toLowerCase().trim();
  const cleanZone = (userZone || "").toLowerCase().trim();

  const homeRoutes = {
    admin: "/admin-home",
    livreur: "/livreur-home",
    "livreur-externe": cleanZone ? `/livreur-secteur/${cleanZone}` : "/acces",
    coursier: "/espace-coursier",
    vendeur: "/vendeur-dashboard",
    client: "/client-home",
    guest: "/acces"
  };

  const isLivreurMatch = 
    (allow.includes("livreur") || allow.includes("livreur-externe") || allow.some(r => r.startsWith("livreur-"))) && 
    cleanRole.startsWith("livreur");

  const isAuthorized = 
    cleanRole === "admin" || 
    allow.includes(cleanRole) || 
    isLivreurMatch || 
    allow.length === 0;

  if (!isAuthorized) {
    const isLoginPage = location.pathname.includes("login") || location.pathname === "/acces" || location.pathname === "/";
    if (isLoginPage) return children;

    if (cleanRole === "guest") {
      return <Navigate to="/acces" state={{ from: location.pathname }} replace />;
    }

    let targetRoute = homeRoutes[cleanRole] || "/client-home";
    if (cleanRole === "livreur-externe" && cleanZone) {
      targetRoute = `/livreur-secteur/${cleanZone}`;
    } else if (cleanRole.startsWith("livreur-") && cleanRole !== "livreur-externe") {
      const zoneStr = cleanRole.replace("livreur-", "");
      targetRoute = `/livreur-secteur/${zoneStr}`;
    }

    if (location.pathname === targetRoute) {
      return children;
    }

    return <Navigate to={targetRoute} replace />;
  }

  return children;
}