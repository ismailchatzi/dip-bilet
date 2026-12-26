"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { VitrinFilters } from "@/components/vitrin/VitrinFilters";
import { DealCard } from "@/components/vitrin/DealCard";
import { airportCoord, type AirportCoord } from "@/lib/airport-coords";
import {
  VITRIN_ORIGIN_AIRPORTS,
  airportsFromDepartureCode,
  type DepartureAirport,
} from "@/lib/departures";
import { destinationByCode } from "@/lib/destinations";
import {
  dealMatchesDests,
  dealMatchesFlightTypes,
  dealMatchesOrigins,
  dealWithinStopLimit,
  dealDestCode,
  isUnverifiedOneWaySum,
  vitrinHeroDeals,
  type FlightTypeFilter,
} from "@/lib/deal-display";
import { sortByFoundAt } from "@/lib/scan/deal-archive";
import { createClient } from "@/lib/supabase/client";
import type { Deal, DealsPayload } from "@/lib/types";

const VitrinMap = dynamic(
  () => import("@/components/vitrin/VitrinMap").then((m) => m.VitrinMap),
  {
    ssr: false,
    loading: () => <div className="vitrin-map" aria-hidden="true" />,
  },
);

export function AccountDeals() {
  const [deals, setDeals] = useState<Deal[]>([]);
  const [destCoords, setDestCoords] = useState<Record<string, AirportCoord>>({});
  const [warning, setWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Kalkış filtresi: üç havalimanı da listede; varsayılan seçim hesap ayarındaki
  // kalkışlar. Vitrinde ek seçim geçicidir (sayfa yenilenince varsayılana döner).
  const airports: DepartureAirport[] = VITRIN_ORIGIN_AIRPORTS;
  const [dests, setDests] = useState<{ code: string; name: string }[]>([]);
  const [defaultOrigins, setDefaultOrigins] = useState<string[]>(
    VITRIN_ORIGIN_AIRPORTS.map((a) => a.code),
  );
  const [selectedOrigins, setSelectedOrigins] = useState<string[]>(
    VITRIN_ORIGIN_AIRPORTS.map((a) => a.code),
  );
  const [selectedDests, setSelectedDests] = useState<string[]>([]);
  const [selectedFlightTypes, setSelectedFlightTypes] = useState<
    FlightTypeFilter[]
  >([]);
  const [priceMin, setPriceMin] = useState(0);
  const [priceMax, setPriceMax] = useState(0);
  const [boundMin, setBoundMin] = useState(0);
  const [boundMax, setBoundMax] = useState(0);
  useEffect(() => {
    let active = true;

    async function load() {
      const supabase = createClient();
      let destCodes: string[] = [];
      let departureCode: string | null = null;

      if (supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("destination_codes, departure_code")
            .eq("id", user.id)
            .maybeSingle();
          destCodes = profile?.destination_codes ?? [];
          departureCode = profile?.departure_code ?? null;
        }
      }

      if (!active) return;

      if (departureCode) {
        const mine = airportsFromDepartureCode(departureCode).map((a) => a.code);
        setDefaultOrigins(mine);
        setSelectedOrigins(mine);
      }

      setDests(
        destCodes
          .map((code) => {
            const found = destinationByCode(code);
            return found
              ? { code: found.code, name: found.name }
              : { code, name: code };
          })
          .sort((a, b) => a.name.localeCompare(b.name, "tr")),
      );

      try {
        const res = await fetch("/api/deals");
        const payload = (await res.json()) as DealsPayload & {
          error?: string;
          destCoords?: Record<string, AirportCoord>;
        };
        if (!active) return;
        if (!res.ok) {
          setWarning(payload.error || "Fırsatlar yüklenemedi.");
          setDeals([]);
        } else {
          const nextDeals = payload.deals ?? [];
          setDeals(nextDeals);
          setDestCoords(payload.destCoords ?? {});
          setWarning(payload.warning ?? null);
          const prices = nextDeals.map((d) => d.price).filter((n) => n > 0);
          if (prices.length > 0) {
            const lo = Math.floor(Math.min(...prices));
            const hi = Math.ceil(Math.max(...prices));
            setBoundMin(lo);
            setBoundMax(hi);
            setPriceMin(lo);
            setPriceMax(hi);
          }
        }
      } catch {
        if (active) {
          setWarning("Fırsatlar yüklenemedi.");
          setDeals([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  const visible = useMemo(
    () =>
      sortByFoundAt(
        vitrinHeroDeals(
          deals.filter(
            (d) =>
              dealMatchesOrigins(d, selectedOrigins) &&
              dealMatchesDests(d, selectedDests) &&
              dealMatchesFlightTypes(d, selectedFlightTypes) &&
              dealWithinStopLimit(d) &&
              !isUnverifiedOneWaySum(d) &&
              d.price >= priceMin &&
              d.price <= priceMax,
          ),
        ),
      ),
    [deals, selectedOrigins, selectedDests, selectedFlightTypes, priceMin, priceMax],
  );

  const originsDefault =
    selectedOrigins.length === defaultOrigins.length &&
    defaultOrigins.every((c) => selectedOrigins.includes(c));
  const priceAll =
    boundMax <= boundMin || (priceMin <= boundMin && priceMax >= boundMax);
  const canClear =
    !originsDefault ||
    selectedDests.length > 0 ||
    selectedFlightTypes.length > 0 ||
    !priceAll;

  function clearFilters() {
    setSelectedOrigins(defaultOrigins);
    setSelectedDests([]);
    setSelectedFlightTypes([]);
    setPriceMin(boundMin);
    setPriceMax(boundMax);
  }

  return (
    <div className="account-section">
      <VitrinFilters
        airports={airports}
        selectedOrigins={selectedOrigins}
        onOriginsChange={setSelectedOrigins}
        dests={dests}
        selectedDests={selectedDests}
        onDestsChange={setSelectedDests}
        selectedFlightTypes={selectedFlightTypes}
        onFlightTypesChange={setSelectedFlightTypes}
        priceMin={priceMin}
        priceMax={priceMax}
        boundMin={boundMin}
        boundMax={Math.max(boundMax, boundMin)}
        onPriceChange={(min, max) => {
          setPriceMin(min);
          setPriceMax(max);
        }}
        onClear={clearFilters}
        canClear={canClear}
      />
      {loading ? <p className="account-muted">Yükleniyor…</p> : null}
      {warning &&
      !warning.includes("eşiğin") &&
      !warning.includes("Tarama tamam") ? (
        <p className="auth-alert auth-alert--error" role="status">
          {warning}
        </p>
      ) : null}
      {!loading && visible.length === 0 ? (
        <div className="empty">
          Şu an eşiğin üzerinde dip fırsat yok. Biraz sonra tekrar bak.
        </div>
      ) : null}
      {visible.some((deal) => {
        const code = dealDestCode(deal);
        return destCoords[code] ?? airportCoord(code);
      }) ? (
        <VitrinMap deals={visible} coords={destCoords} />
      ) : null}
      {visible.length > 0 ? (
        <div className="vitrin-grid">
          {visible.map((deal) => (
            <DealCard key={deal.id} deal={deal} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
