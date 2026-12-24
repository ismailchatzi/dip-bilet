import { HomeDealCarousel } from "@/components/home/HomeDealCarousel";
import { HomeFaq } from "@/components/home/HomeFaq";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { getHomepageArchive } from "@/lib/homepage-archive";

export const revalidate = 300;

export default async function Home() {
  const archive = await getHomepageArchive();
  return (
    <div className="home-light">
      <SiteHeader />

      <main>
        <section className="home-hero">
          <div className="home-hero__media" aria-hidden="true" />
          <div className="home-hero__content">
            <h1>
              Bir sonraki uçuşunda büyük tasarruf et —
              <br />
              sen hiç uğraşma.
            </h1>
            <p>
              Kalkış havaalanından hayal destinasyonlarına ve sürpriz
              rotalara dip bilet çıkınca anında e-posta ile haberin olsun.
            </p>
            <a className="btn btn-hero-light" href="/uye-ol">
              Ücretsiz üye ol
            </a>
          </div>
        </section>

        <section className="home-how" id="nasil">
          <h2>Nasıl çalışır?</h2>
          <p className="home-how__lead">
            Üç adımda Dip Bilet Kulübü’ne katıl — üyelik ücretsiz.
          </p>
          <div className="home-how__grid">
            <article className="home-how__card">
              <div className="home-how__visual home-how__visual--chip">
                <img src="/how-1.webp" alt="Kalkış seçimi" loading="lazy" decoding="async" />
              </div>
              <h3>1. Kalkışını seç</h3>
              <p>
                Takip etmemizi istediğin kalkış noktasını belirle. Şimdilik
                İstanbul (IST / SAW) ve Ankara (ESB) açık.
              </p>
            </article>
            <article className="home-how__card">
              <div className="home-how__visual">
                <img src="/how-2.webp" alt="Destinasyon seçimi" loading="lazy" decoding="async" />
              </div>
              <h3>2. Hayal destinasyonlarını seç</h3>
              <p>
                İlgilendiğin şehirleri işaretle; sürpriz dip rotaları da
                tararız.
              </p>
            </article>
            <article className="home-how__card">
              <div className="home-how__visual">
                <img src="/how-3.webp" alt="Dip fırsat kartları" loading="lazy" decoding="async" />
              </div>
              <h3>3. Dip fırsat uyarısı al</h3>
              <p>
                Ortalamanın çok altına inen veya hata fiyatı yakalandığında
                e-posta ile haberin olsun.
              </p>
            </article>
          </div>
          <div className="home-how__cta">
            <a className="btn btn-join-blue" href="/uye-ol">
              Ücretsiz üye ol
            </a>
          </div>
        </section>

        <HomeDealCarousel deals={archive} />

        <section className="home-mid-cta">
          <h2>
            Bir sonraki kaçamağında binlerce lira
            <br />
            cebinde kalsın — sen hiç arama.
          </h2>
          <p>
            Dip Bilet’e katıl; kalkışına göre dip fırsatlar yakalandığında
            ilk sen duy.
          </p>
          <a className="btn btn-join-blue" href="/uye-ol">
            Ücretsiz üye ol
          </a>
        </section>

        <HomeFaq />

        <section className="home-vacation">
          <div className="home-vacation__copy">
            <h2>Tatili hak ettin</h2>
            <p>
              Kalkışından hayal destinasyonlarına ve sürpriz rotalara dip
              bilet çıkınca e-posta ile haberin olsun.
            </p>
            <a className="btn btn-join-blue" href="/uye-ol">
              Ücretsiz üye ol
            </a>
          </div>
          <div className="home-vacation__phone">
            <img src="/phone-alert.webp" alt="Dip Bilet fırsat uyarısı" loading="lazy" decoding="async" />
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
