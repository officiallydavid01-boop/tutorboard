import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { siteUrl } from "@/lib/site";
import "./globals.css";

const nunito = Nunito({
  subsets: ["latin"],
  variable: "--font-nunito",
  display: "swap",
});

const description =
  "TutorBoard is a shared study board for peer tutoring. Tutors set a time, share a link, and students join the lobby from phone or laptop.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  applicationName: "TutorBoard",
  title: {
    default: "TutorBoard — learn together on one board",
    template: "%s · TutorBoard",
  },
  description,
  openGraph: {
    type: "website",
    siteName: "TutorBoard",
    url: "/",
    title: "TutorBoard — learn together on one board",
    description,
  },
  twitter: {
    card: "summary",
    title: "TutorBoard — learn together on one board",
    description,
  },
};

export const viewport: Viewport = {
  themeColor: "#1f3a2e",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${nunito.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
