import type { Metadata } from "next";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./styles.css";
import "./refinements.css";
import "./whatsapp-inbox.css";

export const metadata: Metadata = {
  title: "ScamSentry - Scam message safety desk",
  description: "Review suspicious messages with a transparent team of AI agents, practice with sample conversations, and get practical safety guidance.",
  other: { "page-type": "software", "site-kind": "software" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-type="software"><body>{children}</body></html>;
}
