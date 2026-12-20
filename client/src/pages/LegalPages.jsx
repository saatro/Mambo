import React, { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { LEGAL_DOCS, LEGAL_LINKS } from "../legal/legalContent";
import { TERMS_VERSION } from "../legal/legalConfig";
import "./LegalPages.css";

/**
 * Page générique des documents juridiques.
 * Usage dans App.js :  <Route path="/cgu" element={<LegalPage docKey="terms" />} />
 * docKey : terms | privacy | refunds | courier | seller | notice
 */
export default function LegalPage({ docKey = "terms" }) {
  const navigate = useNavigate();
  const doc = LEGAL_DOCS[docKey] || LEGAL_DOCS.terms;

  useEffect(() => {
    window.scrollTo(0, 0);
    const prev = document.title;
    document.title = `${doc.title} — Mambo`;
    return () => {
      document.title = prev;
    };
  }, [doc.title]);

  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate("/");
  };

  return (
    <div className="lg-page">
      <div className="lg-card">
        <button type="button" className="lg-back" onClick={goBack}>
          <ArrowLeft size={18} /> Retour
        </button>

        <h1 className="lg-title">{doc.title}</h1>
        {(doc.intro || []).map((t, i) => (
          <p key={`i${i}`} className="lg-intro">
            {t}
          </p>
        ))}

        {doc.sections.map((s) => (
          <section key={s.h} className="lg-section">
            <h2>{s.h}</h2>
            {(s.p || []).map((t, i) => (
              <p key={`p${i}`}>{t}</p>
            ))}
            {s.ul && (
              <ul>
                {s.ul.map((li, i) => (
                  <li key={`l${i}`}>{li}</li>
                ))}
              </ul>
            )}
          </section>
        ))}

        <nav className="lg-links" aria-label="Documents juridiques">
          {LEGAL_LINKS.filter((l) => l.key !== docKey).map((l) => (
            <Link key={l.key} to={l.path}>
              {l.label}
            </Link>
          ))}
        </nav>
        <p className="lg-version">Version {TERMS_VERSION}</p>
      </div>
    </div>
  );
}
