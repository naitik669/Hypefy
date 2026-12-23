/**
 * The square an authenticator app scans, ready to draw.
 *
 * Supabase Auth answers enrolment with bare SVG markup, and supabase-js then
 * puts `data:image/svg+xml;utf-8,` in front of it. The site put the same
 * prefix on again, so the picture's address was a data URL inside a data
 * URL and the browser drew nothing: two-factor could not be turned on.
 *
 * So neither client trusts the shape. Whatever arrives is taken back to the
 * markup, and each draws from that.
 *
 * The markup also has a width and no viewBox. react-native-svg does not
 * scale such a picture, it crops it, and a code missing its right and bottom
 * edge does not scan. The viewBox is added here.
 */
export function authenticatorQrSvg(qr: string): string {
  let svg = qr;
  const prefix = /^data:image\/svg\+xml(;[^,]*)?,/.exec(svg);
  if (prefix) {
    const rest = svg.slice(prefix[0].length);
    svg = prefix[1]?.includes("base64") ? globalThis.atob(rest) : decoded(rest);
  }
  // Past the <?xml?> line, the generator's comment, or a second prefix.
  const start = svg.search(/<svg[\s>/]/);
  if (start > 0) svg = svg.slice(start);

  const open = /^<svg[^>]*>/.exec(svg)?.[0];
  if (!open || /\sviewBox=/.test(open)) return svg;
  const width = /\swidth="(\d+(?:\.\d+)?)/.exec(open)?.[1];
  const height = /\sheight="(\d+(?:\.\d+)?)/.exec(open)?.[1];
  if (!width || !height) return svg;
  return `<svg viewBox="0 0 ${width} ${height}"${svg.slice("<svg".length)}`;
}

/** The same code as an address an <img> can draw. */
export function authenticatorQrSrc(qr: string): string {
  return `data:image/svg+xml,${encodeURIComponent(authenticatorQrSvg(qr))}`;
}

/** Markup with a stray % in it is not percent-encoded; leave it alone. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
