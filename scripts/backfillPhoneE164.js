// Complète le champ `telephoneE164` des profils "users" qui ne l'ont pas.
// Usage (depuis le dossier du serveur, avec les identifiants Firebase Admin déjà configurés) :
//   node scripts/backfillPhoneE164.js            -> simulation (aucune écriture)
//   node scripts/backfillPhoneE164.js --apply    -> écrit les corrections
// Format attendu (comme tes profils clients) : telephone "0702179075" -> telephoneE164 "2250702179075"
import "dotenv/config";
import admin from "firebase-admin";
import fs from "fs";
import path from "path";

// --- INITIALISATION ROBUSTE DE FIREBASE ADMIN ---
if (!admin.apps.length) {
  try {
    let credential;

    if (process.env.FIREBASE_SERVICE_ACCOUNT) {
      // Cas 1 : Le JSON complet est dans la variable d'environnement
      const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
      credential = admin.credential.cert(sa);
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      // Cas 2 : Le chemin vers le fichier JSON est défini dans le .env
      const saPath = path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS);
      const sa = JSON.parse(fs.readFileSync(saPath, "utf8"));
      credential = admin.credential.cert(sa);
    } else {
      // Cas 3 : On cherche directement le fichier à la racine du projet
      const defaultPath = path.resolve("./serviceAccountKey.json");
      if (fs.existsSync(defaultPath)) {
        const sa = JSON.parse(fs.readFileSync(defaultPath, "utf8"));
        credential = admin.credential.cert(sa);
      } else {
        throw new Error("Impossible de trouver les identifiants Firebase. Vérifiez serviceAccountKey.json ou le .env");
      }
    }

    admin.initializeApp({ credential });
    console.log("✅ Firebase Admin initialisé avec succès.\n");
  } catch (err) {
    console.error("❌ Erreur d'initialisation de Firebase Admin :", err.message);
    process.exit(1);
  }
}

const db = admin.firestore();
const APPLY = process.argv.includes("--apply");

function toE164(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("00225")) d = d.slice(2);
  if (d.startsWith("225") && d.length === 13) return d;   // déjà complet
  if (d.length === 10) return `225${d}`;                  // 0702179075 -> 2250702179075
  return null;                                            // format ambigu : à traiter à la main
}

const run = async () => {
  try {
    const snap = await db.collection("users").get();
    let fixed = 0;
    const skipped = [];
    let batch = db.batch();
    let inBatch = 0;

    console.log(`--- Traitement des profils "users" ---`);
    for (const docSnap of snap.docs) {
      const u = docSnap.data();
      if (u.telephoneE164) continue;
      const src = u.telephone || u.phone;
      if (!src) { skipped.push([docSnap.id, u.role, "pas de téléphone"]); continue; }
      const e164 = toE164(src);
      if (!e164) { skipped.push([docSnap.id, u.role, `format inattendu: ${src}`]); continue; }

      console.log(`${APPLY ? "MAJ " : "[simul] "}${docSnap.id} (${u.role || "?"}) ${src} -> ${e164}`);
      fixed++;
      if (APPLY) {
        batch.update(docSnap.ref, { telephoneE164: e164 });
        if (++inBatch === 400) { await batch.commit(); batch = db.batch(); inBatch = 0; }
      }
    }
    if (APPLY && inBatch) await batch.commit();

    // --- Index téléphone : complète telephoneE164 / method / telephone ---
    const idxSnap = await db.collection("phoneIndex").get();
    let idxFixed = 0;
    console.log(`\n--- Traitement des index "phoneIndex" ---`);
    for (const d of idxSnap.docs) {
      const x = d.data();
      const patch = {};
      if (!x.telephoneE164 && /^225\d{10}$/.test(d.id)) patch.telephoneE164 = d.id;
      if (!x.telephone && /^225\d{10}$/.test(d.id)) patch.telephone = d.id.slice(3);
      if (!x.method && x.mamboLockPattern) patch.method = "pattern";
      if (Object.keys(patch).length === 0) continue;
      
      console.log(`${APPLY ? "MAJ " : "[simul] "}phoneIndex/${d.id} (${x.role || "?"}) +${Object.keys(patch).join(", ")}`);
      idxFixed++;
      if (APPLY) await d.ref.update(patch);
    }
    console.log(`${idxFixed} entrée(s) phoneIndex ${APPLY ? "corrigée(s)" : "à corriger"}.`);

    console.log(`\n=========================================`);
    console.log(`${fixed} profil(s) users ${APPLY ? "corrigé(s)" : "à corriger (relancez avec --apply)"}.`);
    if (skipped.length) { 
      console.log("\n⚠️ Utilisateurs ignorés :"); 
      skipped.forEach((s) => console.log(" -", s.join(" | "))); 
    }
    process.exit(0);
  } catch (error) {
    console.error("❌ Erreur lors de l'exécution du script :", error);
    process.exit(1);
  }
};

run();