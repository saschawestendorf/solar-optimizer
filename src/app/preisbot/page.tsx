export const metadata = { title: "SolarOptimizerPreisbot" };

export default function Preisbot() {
  return (
    <main className="mx-auto max-w-2xl p-6 text-sm leading-relaxed">
      <h1 className="mb-3 text-xl font-semibold">SolarOptimizerPreisbot</h1>
      <p className="mb-3">
        Der Preisbot liest für den Komponentenkatalog des Solar Optimizers die Preise einzelner Produktseiten aus Solar-Shops. Er ruft nur
        Seiten auf, die im Katalog hinterlegt sind, höchstens etwa einmal am Tag je Seite und mit mindestens drei Sekunden Abstand je Shop.
      </p>
      <p className="mb-3">
        Gelesen werden ausschließlich maschinenlesbare Preisangaben (schema.org Product und Offer, Microdata, Open Graph). Der Bot beachtet die
        robots.txt; ein Eintrag <code>User-agent: SolarOptimizerPreisbot</code> mit <code>Disallow: /</code> sperrt ihn vollständig.
      </p>
      <p>Jedes Angebot im Katalog verlinkt direkt auf die Produktseite des Shops.</p>
    </main>
  );
}
