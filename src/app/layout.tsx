import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Solar Optimizer",
  description: "Photovoltaik, Speicher und Kleinwindkraft für das eigene Haus auslegen und die Rendite berechnen.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
