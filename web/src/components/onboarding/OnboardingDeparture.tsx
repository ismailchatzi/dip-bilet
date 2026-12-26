"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  departureDisplay,
  filterDepartureSearch,
  getDepartureOption,
  parseDepartureCodes,
  toggleDepartureCode,
} from "@/lib/departures";
import { createClient } from "@/lib/supabase/client";

export function OnboardingDeparture({
  initialCode,
}: {
  initialCode: string;
}) {
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  // Çoklu kalkış: "IST,ESB" gibi (İstanbul için tek seçenek + Ankara).
  const [selectedCode, setSelectedCode] = useState(
    parseDepartureCodes(initialCode || "IST").join(","),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = useMemo(() => filterDepartureSearch(query), [query]);
  const selectedList = parseDepartureCodes(selectedCode);

  function toggle(code: string) {
    const next = toggleDepartureCode(selectedCode, code);
    if (!next) {
      setError("En az bir kalkış seçili olmalı.");
      return;
    }
    setError(null);
    setSelectedCode(next);
  }

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  async function onContinue() {
    setError(null);
    setLoading(true);
    const supabase = createClient();
    if (!supabase) {
      setError("Bağlantı kurulamadı.");
      setLoading(false);
      return;
    }
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setError("Oturum bulunamadı.");
      setLoading(false);
      return;
    }

    const { error: err } = await supabase.from("profiles").upsert(
      {
        id: user.id,
        email: user.email ?? "",
        departure_code: selectedCode,
        onboarding_step: 1,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );

    if (err) {
      setError(err.message);
      setLoading(false);
      return;
    }

    router.push("/onboarding/destinasyonlar");
  }

  return (
    <div className="onboarding-step">
      {error ? <p className="auth-alert auth-alert--error">{error}</p> : null}

      <div className="onboarding-search" ref={wrapRef}>
        <label className="onboarding-search__label" htmlFor="departure-search">
          Kalkış yeri ara
        </label>
        <input
          id="departure-search"
          type="search"
          className="onboarding-search__input"
          placeholder="Örn. istanbul, saw, ankara..."
          value={query}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
        />

        {open && options.length > 0 ? (
          <ul
            className="onboarding-search__list"
            role="listbox"
            aria-multiselectable="true"
          >
            {options.map((opt) => (
              <li key={opt.code}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selectedList.includes(opt.code)}
                  className={[
                    "onboarding-search__option",
                    selectedList.includes(opt.code)
                      ? "onboarding-search__option--selected"
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => {
                    toggle(opt.code);
                    setQuery("");
                    setOpen(false);
                  }}
                >
                  <strong>{opt.label}</strong>
                  <span>{opt.detail}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {open && query && options.length === 0 ? (
          <p className="onboarding-search__empty">
            Eşleşen kalkış yok. Şimdilik İstanbul ve Ankara açık.
          </p>
        ) : null}
      </div>

      <div className="onboarding-selected">
        <span className="onboarding-selected__label">
          {selectedList.length > 1 ? "Seçili kalkışlar" : "Seçili kalkış"}
        </span>
        <strong>{departureDisplay(selectedCode)}</strong>
        <span className="onboarding-selected__hint">
          Birden fazla kalkış seçebilirsin. Çıkarmak için:{" "}
          {selectedList.map((code) => (
            <button
              key={code}
              type="button"
              className="onboarding-selected__remove"
              disabled={selectedList.length < 2}
              onClick={() => toggle(code)}
            >
              {getDepartureOption(code).label} ×
            </button>
          ))}
        </span>
      </div>

      <div className="onboarding-actions">
        <button
          type="button"
          className="btn btn-onboarding"
          disabled={loading || !selectedCode}
          onClick={() => void onContinue()}
        >
          {loading ? "Kaydediliyor…" : "Devam et"}
        </button>
      </div>
    </div>
  );
}
