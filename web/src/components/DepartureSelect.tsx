"use client";

import { useEffect, useState } from "react";
import {
  DEPARTURE_OPTIONS,
  DEFAULT_DEPARTURE_CODE,
  departureDisplay,
  isIstanbulDepartureToken,
  parseDepartureCodes,
  toggleDepartureCode,
} from "@/lib/departures";
import { createClient } from "@/lib/supabase/client";

export function DepartureSelect({
  initialCode,
  onChange,
}: {
  initialCode?: string | null;
  onChange?: (code: string) => void;
}) {
  const [code, setCode] = useState(initialCode || DEFAULT_DEPARTURE_CODE);
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialCode) setCode(initialCode);
  }, [initialCode]);

  const selectedCodes = parseDepartureCodes(code);
  function isSelected(optCode: string) {
    return optCode === "IST"
      ? selectedCodes.some(isIstanbulDepartureToken)
      : selectedCodes.includes(optCode);
  }

  /** Kutucuk gibi: dokununca ekle / çıkar. İstanbul seçiliyse (IST / IST_ONLY / SAW_ONLY) çıkarır. */
  async function toggle(optCode: string, available: boolean) {
    if (!available || loading) return;
    const istToken = selectedCodes.find(isIstanbulDepartureToken);
    const token = optCode === "IST" && istToken ? istToken : optCode;
    const next = toggleDepartureCode(code, token);
    if (!next) {
      setSaved(false);
      setError("En az bir kalkış seçili olmalı.");
      return;
    }
    setError(null);
    setSaved(false);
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

    const { error: updateError } = await supabase.from("profiles").upsert(
      {
        id: user.id,
        email: user.email ?? "",
        departure_code: next,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );

    if (updateError) {
      setError(updateError.message);
      setLoading(false);
      return;
    }

    setCode(next);
    onChange?.(next);
    setSaved(true);
    setLoading(false);
  }

  return (
    <div className="account-prefs departure-prefs">
      <h2>Kalkış yeri</h2>
      <p>
        Dip taramaları seçtiğin kalkışlara göre çalışır. Birden fazla kalkış
        seçebilirsin; vitrin ve bildirimler seçtiklerine göre gelir. Şimdilik
        İstanbul ve Ankara açık; diğer şehirler sırada.
      </p>
      {error ? <p className="auth-alert auth-alert--error">{error}</p> : null}
      {saved ? (
        <p className="auth-alert auth-alert--ok" role="status">
          Kalkışların kaydedildi: {departureDisplay(code)}. Senin için taramaya
          devam ediyoruz.
        </p>
      ) : null}
      <div
        className="departure-grid"
        role="listbox"
        aria-label="Kalkış yeri"
        aria-multiselectable="true"
      >
        {DEPARTURE_OPTIONS.map((opt) => {
          const selected = isSelected(opt.code);
          return (
            <button
              key={opt.code}
              type="button"
              role="option"
              aria-selected={selected}
              disabled={!opt.available || loading}
              className={[
                "departure-chip",
                selected ? "departure-chip--selected" : "",
                !opt.available ? "departure-chip--soon" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onClick={() => void toggle(opt.code, opt.available)}
            >
              <span className="departure-chip__city">{opt.label}</span>
              <span className="departure-chip__airports">{opt.airports}</span>
              {!opt.available ? (
                <span className="departure-chip__badge">Yakında</span>
              ) : selected ? (
                <span className="departure-chip__badge departure-chip__badge--on">
                  Seçili
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
