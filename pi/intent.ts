import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  // The template adds /intent to completion. Rewrite before Pi expands skills
  // so it loads SKILL.md itself and preserves quoted text, newlines and images.
  pi.on("input", (event) => {
    if (event.source === "extension" || !/^\/intent(?:\s|$)/.test(event.text)) return;
    const request = event.text.slice("/intent".length).trimStart();
    return {
      action: "transform",
      text: request ? `/skill:fabric-intent ${request}` : "/skill:fabric-intent",
      images: event.images,
    };
  });
}
