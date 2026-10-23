import React, { useState, useEffect } from "react";
import { auth, db } from "../firebase";
import {
  collection,
  query,
  where,
  onSnapshot,
  
} from "firebase/firestore";
import {
  TrendingUp,
  Calendar,
  ChevronLeft,
  Loader2,
  Wallet,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

function courseGain(c) {
  return Number(
    c.price ||
      c.proposedPrice ||
      c.finalPrice ||
      c.prixLivraison ||
      c.tarif ||
      0
  );
}

export default function HistoriqueGains() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [gains, setGains] = useState([]);
  const [totalGains, setTotalGains] = useState(0);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      setLoading(false);
      return;
    }

    // Courses terminées où le livreur est driverId OU livreurId OU assignedLivreurId
    const q1 = query(
      collection(db, "courses"),
      where("status", "==", "completed"),
      where("driverId", "==", uid)
    );
    const q2 = query(
      collection(db, "courses"),
      where("status", "==", "completed"),
      where("livreurId", "==", uid)
    );

    const map = new Map();
    const apply = () => {
      const list = Array.from(map.values()).sort((a, b) => {
        const ta = a.completedAt?.seconds || a.createdAt?.seconds || 0;
        const tb = b.completedAt?.seconds || b.createdAt?.seconds || 0;
        return tb - ta;
      });
      setGains(list);
      setTotalGains(list.reduce((acc, c) => acc + courseGain(c), 0));
      setLoading(false);
    };

    const un1 = onSnapshot(
      q1,
      (snap) => {
        snap.docs.forEach((d) => map.set(d.id, { id: d.id, ...d.data() }));
        apply();
      },
      () => setLoading(false)
    );
    const un2 = onSnapshot(
      q2,
      (snap) => {
        snap.docs.forEach((d) => map.set(d.id, { id: d.id, ...d.data() }));
        apply();
      },
      () => setLoading(false)
    );

    return () => {
      un1();
      un2();
    };
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="text-indigo-600 animate-spin" size={40} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="p-6 bg-white border-b">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="p-2 mb-4 rounded-full hover:bg-slate-100"
        >
          <ChevronLeft size={24} />
        </button>
        <h1 className="text-2xl font-black uppercase">
          Mes <span className="text-indigo-600">Gains</span>
        </h1>
      </div>

      <div className="p-6">
        <div className="p-6 mb-6 text-white shadow-xl bg-slate-900 rounded-3xl">
          <div className="flex items-center gap-3 mb-2 opacity-70">
            <Wallet size={18} />
            <span className="text-xs font-bold tracking-wider uppercase">
              Total courses terminées
            </span>
          </div>
          <div className="text-4xl font-black">
            {totalGains.toLocaleString()} FCFA
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center gap-2 mb-4 text-slate-400">
            <TrendingUp size={18} />
            <span className="text-xs font-black uppercase">
              Détails des courses
            </span>
          </div>

          {gains.length === 0 ? (
            <div className="py-20 text-center">
              <p className="font-bold text-slate-400">
                Aucun gain enregistré pour le moment.
              </p>
            </div>
          ) : (
            gains.map((gain) => {
              const amount = courseGain(gain);
              const date =
                gain.completedAt?.toDate?.() ||
                gain.createdAt?.toDate?.() ||
                null;
              return (
                <div
                  key={gain.id}
                  className="p-5 bg-white border-2 shadow-sm border-slate-100 rounded-3xl"
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2 text-slate-400">
                      <Calendar size={14} />
                      <span className="text-[10px] font-bold">
                        {date
                          ? date.toLocaleDateString("fr-FR")
                          : "—"}
                      </span>
                    </div>
                    <span className="px-3 py-1 text-[10px] font-black text-emerald-600 bg-emerald-50 rounded-full uppercase">
                      + {amount.toLocaleString()} FCFA
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-600">
                    {gain.pickupAddress ||
                      gain.destination ||
                      `Course #${gain.id.slice(0, 8)}`}
                  </p>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}