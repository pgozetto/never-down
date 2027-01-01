import type { MetadataRoute } from "next";

/** Lets the site be added to a phone's Home Screen. iPhones allow alerts only from there. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Never Down", short_name: "Never Down", id: "/", start_url: "/", display: "standalone",
    background_color: "#eef1f6", theme_color: "#14171f",
    icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png" })),
  };
}
