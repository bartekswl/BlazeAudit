let cachedDocumentCss: string | null = null;
let cachedDocumentCssKey: string | null = null;

/** Embed the renderer's theme, component, and utility styles in a printable document. */
export async function collectDocumentCss(): Promise<string> {
  const sheets = Array.from(document.styleSheets);
  const theme = document.documentElement.getAttribute('data-theme') ?? '';
  const hrefs = sheets.map((sheet) => sheet.href ?? `inline:${sheet.ownerNode?.nodeName ?? '?'}`);
  const key = `${theme}|${sheets.length}|${hrefs.join('\n')}`;
  if (cachedDocumentCss && cachedDocumentCssKey === key) return cachedDocumentCss;

  const parts: string[] = [];
  for (const sheet of sheets) {
    try {
      const rules = sheet.cssRules;
      const ruleTexts: string[] = new Array(rules.length);
      for (let i = 0; i < rules.length; i += 1) {
        ruleTexts[i] = rules[i].cssText;
      }
      const text = ruleTexts.join('\n');
      if (text) parts.push(text);
    } catch {
      // Cross-origin or file stylesheets can block cssRules.
      if (sheet.href) {
        try {
          const response = await fetch(sheet.href);
          parts.push(await response.text());
        } catch {
          /* skip unreadable sheet */
        }
      }
    }
  }
  cachedDocumentCss = parts.join('\n');
  cachedDocumentCssKey = key;
  return cachedDocumentCss;
}
