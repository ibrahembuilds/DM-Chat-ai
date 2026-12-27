/**
 * What a customer sees. DMs show markdown as raw characters, and smaller models write it anyway, or leave a
 * "[Booking Link]" placeholder where the address should be. `link` is the agent's own link.
 */
export function dmText(text: string, link = "") {
  return text
    .replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, url: string) => (label.includes("://") || /\b(link|here)\b/i.test(label) ? url : `${label}: ${url}`))
    .replace(/\[[^\]\n]*\blink\b[^\]\n]*\] ?/gi, (m) => (!link ? m : text.includes(link) ? "" : m.replace(/\[.*\]/, link)))
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .trim();
}
