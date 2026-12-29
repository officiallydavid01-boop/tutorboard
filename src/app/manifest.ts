import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TutorBoard — learn together on one board",
    short_name: "TutorBoard",
    description:
      "A shared study board for small peer classes. Tutors set a time, share a link, and students join the lobby from phone or laptop.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f1e6",
    theme_color: "#1f3a2e",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
