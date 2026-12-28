// What is taken out of an address. Add the ones that annoy you.
const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|igsh|igshid|mc_cid|mc_eid|_hsenc|_hsmi)$/i;

/** The address without the parts that only say where you came from. */
export function clean(address) {
  const url = new URL(address);
  // The rest is left letter for letter: rewriting it could break the link.
  const kept = url.search
    .slice(1)
    .split("&")
    .filter((part) => part && !TRACKING.test(part.split("=")[0]));
  url.search = kept.join("&");
  return url.href;
}

/** A link for Markdown: notes, GitHub, Discord. */
export function markdown(title, address) {
  const text = title.replace(/\s+/g, " ").trim().replace(/[\\[\]]/g, "\\$&");
  const target = address.replaceAll("(", "%28").replaceAll(")", "%29");
  return `[${text || target}](${target})`;
}
