// Supprime le schéma en clair (champ "mamboLockPattern") des collections users et phoneIndex.
// Usage :  node purge-pattern-fields.mjs            → simulation (ne modifie rien)
//          node purge-pattern-fields.mjs --apply    → supprime réellement
// ⚠️ À lancer APRÈS déploiement du nouveau serveur + du nouveau client, et après avoir
//    vérifié que ce champ n'est plus lu nulle part dans src/ (recherche "mamboLockPattern").
import "dotenv/config";
import admin from "firebase-admin";

const APPLY = process.argv.includes("--apply");
admin.initializeApp({
  credential: admin.credential.cert({
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
  }),
});
const db = admin.firestore();

for (const col of ["phoneIndex", "users"]) {
  let found = 0;
  let batch = db.batch();
  let inBatch = 0;
  const snap = await db.collection(col).get();
  for (const d of snap.docs) {
    if (!("mamboLockPattern" in d.data())) continue;
    found++;
    if (!APPLY) continue;
    batch.update(d.ref, { mamboLockPattern: admin.firestore.FieldValue.delete() });
    if (++inBatch === 400) { await batch.commit(); batch = db.batch(); inBatch = 0; }
  }
  if (APPLY && inBatch) await batch.commit();
  console.log(`${col} : ${found} document(s) ${APPLY ? "nettoyé(s)" : "à nettoyer (simulation)"}`);
}
process.exit(0);