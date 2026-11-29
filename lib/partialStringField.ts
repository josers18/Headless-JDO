// Decodes the (possibly truncated) JSON string value of "content" in a partial object.
export function partialStringField(buf: string, field: "content" | "situation" | "why_it_matters"): string {
  const m = new RegExp('"' + field + '"\\s*:\\s*"').exec(buf);
  if (!m) return "";
  let body = "";
  for (let i = m.index + m[0].length; i < buf.length; i++) {
    const c = buf[i];
    if (c === "\\") {
      const esc = buf[i + 1];
      if (esc === undefined) break; // incomplete escape at end of buffer
      if (esc === "u") {
        if (i + 5 >= buf.length) break;
        body += buf.slice(i, i + 6);
        i += 5;
      } else {
        body += c + esc;
        i++;
      }
    } else if (c === '"') {
      break; // end of string
    } else {
      body += c;
    }
  }
  try {
    return JSON.parse(`"${body}"`);
  } catch {
    return "";
  }
}

