// src/components/PhoneVerifyGate.jsx
// Porte de vérification du numéro WhatsApp.
// - Compte déjà vérifié (users/{uid}.phoneVerified === true) : ne rend rien.
// - Sinon : écran plein écran qui bloque l'accueil jusqu'à la vérification.
//
// Flux : /api/verify/start → l'utilisateur envoie "MAMBO-XXXXXXXX" au bot WhatsApp
//        → le bot répond avec un code → /api/verify/confirm.
// Numéro saisi par erreur : /api/verify/change-phone puis updatePassword (le mot de passe dérive du numéro).
//
// Usage : <PhoneVerifyGate userData={userData} />   (userData = document users/{uid} déjà écouté par l'écran)
//         blocking={false} pour une simple pastille + fenêtre fermable.
import { updatePassword } from "firebase/auth";
import { CheckCircle2, Copy, Loader2, LogOut, MessageCircle, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { auth } from "../firebase";
import { generatePatternPassword } from "../mamboUtils";
import MamboLock from "./MamboLock";
import "./PhoneVerifyGate.css";

// URL du serveur du bot (Render). Ex : REACT_APP_BOT_API_URL=https://mambo-bot.onrender.com
const API_BASE = String(process.env.REACT_APP_BOT_API_URL || process.env.REACT_APP_API_URL || "").replace(/\/$/, "");

const POLL_MS = 8000;

async function api(path, { method = "GET", body } = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("Session expirée. Reconnectez-vous.");
  const token = await user.getIdToken();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      const err = new Error(data.error || "Erreur réseau. Réessayez.");
      err.code = data.code;
      err.data = data;
      throw err;
    }
    return data;
  } catch (err) {
    if (err.name === "AbortError") throw new Error("Le serveur ne répond pas. Réessayez.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const formatBotNumber = (n) => {
  const d = String(n || "").replace(/\D/g, "");
  return d.length === 13 && d.startsWith("225") ? `+225 ${d.slice(3).replace(/(\d{2})(?=\d)/g, "$1 ").trim()}` : `+${d}`;
};

const formatClock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const toLocalPhone = (raw) => {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("225") && d.length === 13) d = d.slice(3);
  if (d.length === 9) d = `0${d}`;
  return d;
};

export default function PhoneVerifyGate({ userData, blocking = true }) {
  const [session, setSession] = useState(null);
  const [step, setStep] = useState("intro"); // intro | waiting | change
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [done, setDone] = useState(false);
  const [open, setOpen] = useState(false); // fenêtre ouverte en mode "pastille"
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Correction de numéro
  const [newPhone, setNewPhone] = useState("");
  const [newPattern, setNewPattern] = useState([]);
  const [lockKey, setLockKey] = useState(0);

  const needed = !!userData && userData.phoneVerified !== true && !done;
  const soft = !blocking;
  const cardVisible = needed && (!soft || open);
  const canChangePhone = userData?.method === "pattern" && !!userData?.mamboLockPattern;

  const startSession = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const d = await api("/api/verify/start", { method: "POST" });
      if (d.verified) {
        setDone(true);
        return;
      }
      setSession(d);
      setCode("");
      setCodeSent(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, []);

  // Prépare la référence dès que l'écran est visible : le bouton WhatsApp est alors un vrai lien (pas de popup bloquée).
  useEffect(() => {
    if (cardVisible && step !== "change" && !session && !busy && !error) startSession();
  }, [cardVisible, step, session, busy, error, startSession]);

  // Compte à rebours
  useEffect(() => {
    if (!cardVisible) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [cardVisible]);

  // Suivi : le bot a-t-il envoyé le code ? (léger : une requête toutes les 8 s, seulement écran au premier plan)
  useEffect(() => {
    if (!cardVisible || step !== "waiting") return undefined;
    let stopped = false;
    const poll = async () => {
      if (stopped || document.hidden) return;
      try {
        const d = await api("/api/verify/status");
        if (stopped) return;
        if (d.verified) setDone(true);
        else setCodeSent(!!d.codeSent);
      } catch (_) {
        /* silencieux : on réessaie au prochain tour */
      }
    };
    poll();
    const iv = setInterval(poll, POLL_MS);
    document.addEventListener("visibilitychange", poll);
    return () => {
      stopped = true;
      clearInterval(iv);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [cardVisible, step]);

  // Empêche de faire défiler la carte derrière la porte
  useEffect(() => {
    if (!cardVisible) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [cardVisible]);

  const remainingMs = session ? session.expiresAt - now : 0;
  const expired = !!session && remainingMs <= 0;
  const botNumber = useMemo(() => formatBotNumber(session?.waNumber), [session]);

  const submit = async (e) => {
    if (e) e.preventDefault();
    if (code.length !== 6 || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/verify/confirm", { method: "POST", body: { code } });
      setDone(true);
    } catch (err) {
      const left = err.data?.attemptsLeft;
      setError(left != null ? `${err.message} ${left} essai${left > 1 ? "s" : ""} restant${left > 1 ? "s" : ""}.` : err.message);
      setCode("");
      if (["LOCKED", "EXPIRED", "NO_SESSION"].includes(err.code)) {
        setSession(null);
        setStep("intro");
      }
    } finally {
      setBusy(false);
    }
  };

  const submitChange = async () => {
    if (busy) return;
    setError("");
    const stored = String(userData?.mamboLockPattern || "");
    if (newPattern.join("-") !== stored) {
      setError("Schéma incorrect.");
      setLockKey((k) => k + 1);
      setNewPattern([]);
      return;
    }
    const digits = toLocalPhone(newPhone);
    if (!/^0\d{9}$/.test(digits)) {
      setError("Numéro invalide (10 chiffres, ex : 0707070707).");
      return;
    }

    setBusy(true);
    let changed;
    try {
      changed = await api("/api/verify/change-phone", { method: "POST", body: { newPhone: digits } });
    } catch (err) {
      setError(err.message);
      setBusy(false);
      return;
    }

    try {
      // Le mot de passe Firebase dérive du schéma et du numéro : on le recalcule avec le nouveau numéro.
      await updatePassword(auth.currentUser, generatePatternPassword(newPattern, digits));
    } catch (err) {
      try {
        await api("/api/verify/change-phone", { method: "POST", body: { newPhone: changed.oldPhone } });
      } catch (_) {
        /* retour arrière impossible : l'assistance devra corriger */
      }
      setError(
        err.code === "auth/requires-recent-login"
          ? "Pour votre sécurité, reconnectez-vous puis réessayez."
          : "Impossible de corriger le numéro. Réessayez."
      );
      setBusy(false);
      return;
    }

    setNotice(`Numéro corrigé. Connectez-vous désormais avec le ${digits}.`);
    setNewPhone("");
    setNewPattern([]);
    setLockKey((k) => k + 1);
    setSession(null);
    setStep("intro");
    setBusy(false);
  };

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(session.message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (_) {
      /* presse-papiers indisponible : le message reste affiché */
    }
  };

  const restart = () => {
    setSession(null);
    setStep("intro");
    setError("");
    // l'effet de préparation relance /api/verify/start dès que session est vide
  };

  if (!needed) return null;

  if (soft && !open) {
    return (
      <button type="button" className="pvg-pill" onClick={() => setOpen(true)}>
        <ShieldCheck size={15} />
        <span>Vérifier mon numéro</span>
      </button>
    );
  }

  const noSession = !session;

  return (
    <div className="pvg-overlay" role="dialog" aria-modal="true" aria-labelledby="pvg-title">
      <div className="pvg-card">
        {soft && (
          <button type="button" className="pvg-close" onClick={() => setOpen(false)} aria-label="Plus tard">
            <X size={18} />
          </button>
        )}

        <div className="pvg-badge">
          <ShieldCheck size={26} />
        </div>
        <h2 id="pvg-title" className="pvg-title">
          {step === "change" ? "Corriger mon numéro" : "Vérifiez votre numéro WhatsApp"}
        </h2>

        {step !== "change" && (
          <>
            <p className="pvg-lead">
              Confirmez que le numéro <strong>{session?.maskedPhone || "de votre compte"}</strong> est bien le vôtre. C'est ce qui
              vous permet de recevoir vos courses et vos notifications.
            </p>

            <ol className="pvg-steps">
              <li className={step === "intro" ? "is-current" : "is-done"}>
                <span>1</span>
                Envoyez le message prérempli au bot Mambo sur WhatsApp
              </li>
              <li className={step === "waiting" ? (codeSent ? "is-done" : "is-current") : ""}>
                <span>2</span>
                Le bot vous répond avec un code à 6 chiffres
              </li>
              <li className={step === "waiting" && codeSent ? "is-current" : ""}>
                <span>3</span>
                Saisissez ce code ici
              </li>
            </ol>
          </>
        )}

        {notice && step !== "change" && <div className="pvg-notice">{notice}</div>}

        {error && (
          <div className="pvg-error" role="alert">
            {error}
          </div>
        )}

        {step === "intro" && (
          <>
            {noSession || expired ? (
              <button type="button" className="pvg-btn pvg-btn--wa" onClick={restart} disabled={busy}>
                {busy ? <Loader2 className="pvg-spin" size={18} /> : <RefreshCw size={18} />}
                {expired ? "Code expiré : en obtenir un nouveau" : error ? "Réessayer" : "Préparation…"}
              </button>
            ) : (
              <a
                className="pvg-btn pvg-btn--wa"
                href={session.waLink}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setStep("waiting")}
              >
                <MessageCircle size={18} />
                Ouvrir WhatsApp et envoyer
              </a>
            )}

            {session && !expired && (
              <div className="pvg-manual">
                <span>WhatsApp ne s'ouvre pas ? Envoyez</span>
                <button type="button" className="pvg-copy" onClick={copyMessage}>
                  <code>{session.message}</code>
                  {copied ? <CheckCircle2 size={14} /> : <Copy size={14} />}
                </button>
                <span>au {botNumber}</span>
              </div>
            )}

            <button type="button" className="pvg-link" onClick={() => setStep("waiting")} disabled={noSession}>
              J'ai déjà envoyé le message
            </button>
            {canChangePhone && (
              <button
                type="button"
                className="pvg-link"
                onClick={() => {
                  setError("");
                  setNotice("");
                  setStep("change");
                }}
              >
                Ce n'est pas mon numéro
              </button>
            )}
          </>
        )}

        {step === "waiting" && (
          <form onSubmit={submit} className="pvg-form">
            <div className={`pvg-status ${codeSent ? "is-ok" : ""}`}>
              {codeSent ? (
                <>
                  <CheckCircle2 size={16} /> Code envoyé sur WhatsApp
                </>
              ) : (
                <>
                  <Loader2 className="pvg-spin" size={16} /> En attente de votre message WhatsApp…
                </>
              )}
            </div>

            <input
              className="pvg-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="••••••"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              aria-label="Code de vérification à 6 chiffres"
            />

            <button type="submit" className="pvg-btn pvg-btn--primary" disabled={busy || code.length !== 6}>
              {busy ? <Loader2 className="pvg-spin" size={18} /> : "Valider le code"}
            </button>

            <div className="pvg-row">
              {session && !expired && (
                <a className="pvg-link" href={session.waLink} target="_blank" rel="noopener noreferrer">
                  Rouvrir WhatsApp
                </a>
              )}
              {session && <span className="pvg-timer">{expired ? "Expiré" : formatClock(remainingMs)}</span>}
              <button type="button" className="pvg-link" onClick={restart} disabled={busy}>
                Nouveau code
              </button>
            </div>
          </form>
        )}

        {step === "change" && (
          <div className="pvg-form">
            <p className="pvg-lead">
              Saisissez le bon numéro WhatsApp et retracez votre schéma de sécurité pour confirmer que c'est bien vous.
            </p>

            <input
              className="pvg-phone"
              type="tel"
              inputMode="tel"
              placeholder="Nouveau numéro (ex : 0707070707)"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              aria-label="Nouveau numéro WhatsApp"
            />

            <div className="pvg-lock">
              <MamboLock
                key={lockKey}
                onChange={(p) => setNewPattern(p)}
                onComplete={(p) => setNewPattern(p)}
                loading={busy}
                size={180}
              />
            </div>

            <button
              type="button"
              className="pvg-btn pvg-btn--primary"
              onClick={submitChange}
              disabled={busy || newPattern.length < 3 || toLocalPhone(newPhone).length !== 10}
            >
              {busy ? <Loader2 className="pvg-spin" size={18} /> : "Corriger mon numéro"}
            </button>

            <button
              type="button"
              className="pvg-link"
              onClick={() => {
                setError("");
                setStep("intro");
                setSession(null);
              }}
              disabled={busy}
            >
              Retour
            </button>
          </div>
        )}

        {!soft && (
          <button type="button" className="pvg-logout" onClick={() => auth.signOut()}>
            <LogOut size={14} /> Se déconnecter
          </button>
        )}
      </div>
    </div>
  );
}