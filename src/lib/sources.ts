export interface Source {
  title: string;
  url: string;
  host: string;
}

/**
 * The pages a web search came back with. Search connectors answer with text
 * ("Title: …", "URL: …") or JSON; both name the title close to the address.
 */
export function sources(text: string, most = 8): Source[] {
  const out: Source[] = [];
  let title = "";
  for (const line of text.split(/\n|(?<=[,{}])/)) {
    const named = /"?\btitle"?\s*:\s*"?(.+?)"?,?\s*$/i.exec(line);
    if (named?.[1]) title = named[1];
    for (const [found] of line.matchAll(/https:\/\/[^\s"'<>)\]}]+/g)) {
      const url = found.replace(/[.,;:]+$/, "");
      if (out.length === most || out.some((s) => s.url === url) || !URL.canParse(url)) continue;
      const { host } = new URL(url);
      out.push({ title: title || host, url, host: host.replace(/^www\./, "") });
      title = "";
    }
  }
  return out;
}
