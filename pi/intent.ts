import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  // Rewrite the exact alias before Pi's template parser can join or unquote
  // arguments. Pi alone decides whether to expand it: sendUserMessage callers
  // must opt in with expandPromptTemplates. Never load a skill in this hook.
  pi.on("input", (event) => {
    if (!/^\/intent(?:\s|$)/.test(event.text)) return;
    const request = event.text.slice("/intent".length).trimStart();
    return {
      action: "transform",
      text: request ? `/skill:fabric-intent ${request}` : "/skill:fabric-intent",
      images: event.images,
    };
  });
}
