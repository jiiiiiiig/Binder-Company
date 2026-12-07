import type { Metadata } from "next";
import "./styles/order.css";
import "./styles/compatibility.css";
import "./globals.css";
import "./extra.css";
import "./v3.css";
import "./v4.css";
import "./v5.css";
import "./v6.css";
import "./v7.css";
import "./v8.css";
import "./module-nav.css";
import "./workspace-revisions.css";
import "./styles/index.css";

export async function generateMetadata(): Promise<Metadata> {
  return {
    icons: { icon: "/binder-logo.png" },
    title: "BINDER 바인더",
    description: "HR·과제관리와 매출·매입관리를 한곳에서 관리합니다.",
    openGraph: {
      title: "BINDER 바인더",
      description: "HR·과제관리 · 매출·매입관리",
    },
    twitter: {
      card: "summary",
      title: "BINDER 바인더",
      description: "HR·과제관리 · 매출·매입관리",
    },
  };
}
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
