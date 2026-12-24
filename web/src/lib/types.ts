export type DealDateOption = {
  outboundDate: string;
  returnDate: string;
  price: number;
  airline?: string;
  origin?: string;
  /** Kuyruğa eklenme zamanı — FIFO ve “eski fırsat” notu. */
  foundAt?: string;
  source?: "gdeals" | "scrappa" | "manual" | "external";
  /** Şehrin ekstra havalimanı (BGY, SHJ…); yoksa şehir kodu. */
  destAirport?: string;
};

export type Deal = {
  id: string;
  destination: string;
  /** Şehrin ekstra havalimanı (BGY, SHJ…); yoksa id’deki şehir kodu. */
  destAirport?: string;
  country?: string;
  price: number;
  /** Kartta üstü çizili referans */
  averagePrice?: number;
  /** Detay: Fiyat Eşiği = gerçek kapı (snapshot) */
  thresholdPrice?: number;
  discountPercent?: number;
  currency: string;
  outboundDate?: string;
  returnDate?: string;
  airline?: string;
  stops?: number;
  googleFlightsUrl?: string;
  departureLabel: string;
  foundAt?: string;
  /** Canlı paket doğrulama zamanı */
  verifiedAt?: string;
  /** Son kontrol */
  lastCheckedAt?: string;
  /** MUTLAK_FIRSAT | SEZONLUK_DIP */
  dealBadge?: "MUTLAK_FIRSAT" | "SEZONLUK_DIP";
  /** Google Deals / harici: şehir görseli */
  photoUrl?: string;
  /** Google: yolcu sorumluluğunda aktarma (ayrı bilet) */
  selfTransfer?: boolean;
  /** Aynı karttaki diğer tarihler (en fazla 10; kahraman hariç) */
  dateOptions?: DealDateOption[];
};

/** Günlük kuyruk adımı (near bitince full N vb.). */
export type ScrappaQueueItem =
  | { window: "near" }
  | { window: "full"; chunk: number };

export type ScrappaJob = {
  status: "running" | "idle";
  window: "full" | "near";
  destIndex: number;
  dateIndex: number;
  legIndex: number;
  /** Bitince rematch sonrası işlenecek adımlar. */
  queue: ScrappaQueueItem[];
  heartbeatAt: string;
  startedAt: string;
  scanned: number;
  saved: number;
  lastError?: string;
  pausedUntil?: string;
  /** Art arda oturum/503 (cookie_session / request_exhausted). 200’de sıfır. */
  sessionFailStreak?: number;
  /** Elle askı: cron yeniden başlatmaz. */
  halted?: boolean;
  /** Full dilim: dahil başlangıç index. */
  destStart?: number;
  /** Full dilim: exclusive bitiş index. */
  destLimit?: number;
  /** 1..7 full chunk. */
  chunk?: number;
  /** Diğer full dilim (B: 1. full chunk; rematch destCodes için). */
  partnerChunk?: number;
  /** partnerChunk diliminin one-way startedAt (B 1.→2. full zincirinde obs penceresi). */
  partnerStartedAt?: string;
  /** Bu one-way bitince rematch yok (B'nin 1. full'ü). */
  skipRematch?: boolean;
  /** B full: bu dilimde şehir bitiminde doğrulaması ele alınmış (aday var/yok) şehirler. */
  cityRematched?: string[];
};

/**
 * Rematch + booking — one-way gibi kaldığı yerden (cron drain her 4 dk).
 * Oturum kopunca pause; cron devam eder.
 */
export type ScrappaRematchJob = {
  status: "running" | "idle";
  phase: "rt" | "booking";
  /** SCRAPPA_DESTINATIONS içinde sıradaki şehir index. */
  destIndex: number;
  /** Booking fazında şehir içi paket index (kaldığı yerden). */
  bookingItemIndex?: number;
  /**
   * RT fazında mevcut şehirde tamamlanan verify denemesi sayısı.
   * 502 olunca artmaz; kaldığı adaydan devam.
   */
  rtVerifyAttempt?: number;
  /** Booking: aynı kalemde art arda upstream hatası; limitte RT fiyatıyla geçilir. */
  bookingAttempt?: number;
  heartbeatAt: string;
  startedAt: string;
  pausedUntil?: string;
  sessionFailStreak?: number;
  lastError?: string;
  /** Rematch bitince one-way kuyruğu (near→full zinciri). */
  continueQueue?: ScrappaQueueItem[];
  notify?: boolean;
  rtBreatherDone?: boolean;
  bookingBreatherDone?: boolean;
  /** Doluysa yalnız bu şehirler. Boşsa 28 şehir. */
  destCodes?: string[];
  partnerChunk?: number;
  /**
   * Rematch adayları yalnız bu one-way yazım penceresinden.
   * Near → o near job; 2 full → iki full job’unun birleşik penceresi.
   */
  obsObservedAtGte?: string;
  obsObservedAtLt?: string;
  obsOutboundDateGte?: string;
  obsOutboundDateLte?: string;
  /**
   * RT fazında biriken adaylar (şehir kodu → paketler).
   * JSON-serializable Deal + booking hook.
   */
  pendingByDest?: Record<
    string,
    Array<{
      deal: Deal;
      booking?: {
        origin: string;
        destCode: string;
        gateKey?: string;
        airport?: string;
        departureDate: string;
        listPrice: number;
        bookingToken?: string;
        airlineCode?: string;
        flightNumber?: string;
        monthStats: {
          sampleCount: number;
          distinctOutboundDays: number;
          median: number | null;
        };
      };
    }>
  >;
  /**
   * 3×502 ile ertelenen RT adayları — deferUntil sonra aynı gün 1 kez daha.
   */
  deferredRt?: Array<{
    destCode: string;
    outboundDate: string;
    returnDate: string;
    deferUntil: string;
    deferRetries: number;
    /** Adayın çıktığı gözlem penceresi — tekrar denemede aynı veriye bakılır. */
    obs?: {
      observedAtGte?: string;
      observedAtLt?: string;
      outboundDateGte?: string;
      outboundDateLte?: string;
    };
  }>;
  /** Doluysa yalnız bu tarihler ("gidiş|dönüş") doğrulanır: ertelenen adayın tekrar turu. */
  onlyPairs?: string[];
};

/** Vitrine girip çıkmış şehirler — hayal destinasyon seçenekleri (kalıcı). */
export type SeenDestination = {
  code: string;
  name: string;
  firstSeenAt: string;
  lastSeenAt: string;
};

export type DealsPayload = {
  source: "serpapi" | "searchapi" | "cache" | "demo";
  fetchedAt: string;
  /** Son Google Deals çekimi (kota / throttle). Scrappa foldShowcase silmez. */
  googleDealsFetchedAt?: string;
  departure: string;
  deals: Deal[];
  /** Uçuş günü geçmiş kartlar; anasayfa ertesi gün gösterir. */
  archive?: Deal[];
  /**
   * Elle / güvenlik için vitrinden düşürülen şehirler.
   * patchScanBoard birleştirince geri gelmesin; o şehre yeni kart yazılınca listeden çıkar.
   */
  suppressedDestCodes?: string[];
  /** Şehir başına bugüne kadar vitrine girmiş en ucuz paket (kalıcı; anasayfa kartları). */
  cityLows?: Deal[];
  warning?: string;
  /** Scrappa tarama defteri — vitrine gitmez. */
  scrappaJob?: ScrappaJob;
  /** Rematch+booking kaldığı yerden — cron drain her 4 dk devam eder. */
  scrappaRematchJob?: ScrappaRematchJob;
  /** B hesabı one-way defteri. A ile aynı satıra yazılmaz. */
  scrappaJobB?: ScrappaJob;
  scrappaRematchJobB?: ScrappaRematchJob;
  /**
   * Hayal destinasyon kataloğu: canlı + arşiv + geçmişte görülenler.
   * Kart arşivden silinse de kod burada kalır; yeni şehir vitrine girince eklenir.
   */
  seenDestinations?: SeenDestination[];
};
