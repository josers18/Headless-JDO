import { findCrmEntities, withJdoReadSession } from "@/lib/mcp/jdoOperations";
import { ensureFreshToken } from "@/lib/salesforce/token";
import { runSoqlViaMcp } from "@/lib/salesforce/mcpQuery";
import { log } from "@/lib/log";

function soqlQuote(s: string): string {
  return `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

type Row = {
  type: "Contact" | "Account";
  Id: string;
  Name: string;
  PersonContactId?: string;
};

type Entity = { client_id: string; client_name: string };

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Prefer exact / same-first+last over loose substring matches. */
function scoreMatch(request: string, sfName: string): number {
  const a = norm(request);
  const b = norm(sfName);
  if (a === b) return 100;
  const aParts = a.split(" ");
  const bParts = b.split(" ");
  if (aParts.length >= 2 && bParts.length >= 2) {
    const af = aParts[0]!;
    const al = aParts[aParts.length - 1]!;
    const bf = bParts[0]!;
    const bl = bParts[bParts.length - 1]!;
    if (af === bf && al === bl) return 96;
  }
  if (b.startsWith(a) || a.startsWith(b)) return 85;
  if (b.includes(a) || a.includes(b)) return 72;
  const tokens = a.split(/\s+/).filter((t) => t.length > 1);
  if (tokens.length && tokens.every((t) => b.includes(t))) return 58;
  return 0;
}

function pickBestRow(
  request: string,
  rows: Row[],
  minScore: number
): Row | null {
  const scored = rows.map(row => ({row, score: scoreMatch(request, row.Name)}));
  const top = Math.max(minScore, ...scored.map(({score}) => score));
  const matches = scored.filter(({score}) => score === top).map(({row}) => row);
  const personContacts = new Set(matches.map(row => row.PersonContactId).filter(Boolean));
  // A person account and its underlying contact can appear in the same search.
  const distinct = matches.filter(row => !personContacts.has(row.Id));
  return distinct.length === 1 ? distinct[0]! : null;
}

function readString(rec: Record<string, unknown>, field: string): string | undefined {
  const v = rec[field];
  if (typeof v === "string") return v;
  return undefined;
}

function rowsFromSoql(
  records: Array<Record<string, unknown>>,
  type: Row["type"]
): Row[] {
  const out: Row[] = [];
  for (const r of records) {
    const id = readString(r, "Id");
    const nm = readString(r, "Name");
    if (!id || !nm || !/^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(id) || !id.startsWith(type === "Account" ? "001" : "003")) continue;
    out.push({ type, Id: id, Name: nm.trim(), PersonContactId: readString(r, "PersonContactId") });
  }
  return out;
}

export async function POST(req: Request) {
  return withJdoReadSession(() => resolveNames(req));
}

async function resolveNames(req: Request) {
  const token = await ensureFreshToken();
  if (!token) {
    return Response.json({ entities: [] }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { names?: unknown } | null;
  const raw = Array.isArray(body?.names)
    ? body.names.filter((x): x is string => typeof x === "string")
    : [];
  const unique = [...new Set(raw.map((s) => s.trim()).filter(s => s.length > 0 && s.length <= 255 && !/[\u0000-\u001f]/.test(s)))].slice(0, 12);
  if (unique.length === 0) {
    return Response.json({ entities: [] });
  }

  const inList = unique.map(soqlQuote).join(",");
  const allRows: Row[] = [];

  const runOne = async (
    obj: Row["type"],
    soql: string
  ): Promise<Row[]> => {
    try {
      const records = await runSoqlViaMcp(token.access_token, soql, req.signal).catch(error => {
        if (!soql.includes(", PersonContactId FROM Account") || req.signal.aborted) throw error;
        // Person accounts are optional. Preserve the ordinary Account lookup.
        return runSoqlViaMcp(token.access_token, soql.replace(", PersonContactId FROM Account", " FROM Account"), req.signal);
      });
      return rowsFromSoql(records, obj);
    } catch (e) {
      log.warn("sf_entity_by_name_query_failed", {
        object: obj,
        err: String(e),
      });
      return [];
    }
  };

  const exactContact = `SELECT Id, Name FROM Contact WHERE Name IN (${inList}) LIMIT 50`;
  const exactAccount = `SELECT Id, Name, PersonContactId FROM Account WHERE Name IN (${inList}) LIMIT 50`;
  const [ec, ea] = await Promise.all([
    runOne("Contact", exactContact),
    runOne("Account", exactAccount),
  ]);
  allRows.push(...ec, ...ea);

  const entities: Entity[] = [];
  const seenPair = new Set<string>();
  const pushEntity = (request: string, row: Row) => {
    const key = `${row.Id}\t${norm(request)}`;
    if (seenPair.has(key)) return;
    seenPair.add(key);
    entities.push({ client_id: row.Id, client_name: request.trim() });
  };
  for (const name of unique) {
    const row = pickBestRow(name, allRows, 100);
    if (row) pushEntity(name, row);
  }

  const unresolved = unique.filter(name => !allRows.some(row => norm(row.Name) === norm(name)));
  if (unresolved.length === 1 && process.env.SF_ENTITY_FIND_ENABLED !== "false") {
    const name = unresolved[0]!;
    try {
      const found = await findCrmEntities(token.access_token, name, req.signal);
      const candidates = [...rowsFromSoql(found, "Account"), ...rowsFromSoql(found, "Contact")];
      const row = pickBestRow(name, candidates, 85);
      if (row) {
        pushEntity(name, row);
        return Response.json({entities});
      }
      // Preserve ambiguity when two accessible profiles score equally.
      if (candidates.some(candidate => scoreMatch(name, candidate.Name) >= 85))
        return Response.json({entities});
    } catch { /* Index or tool unavailable. Read current records by prefix. */ }
  }
  const likeClauses = unresolved.map(name =>
    "Name LIKE " + soqlQuote(name).slice(0, -1).replace(/[%_]/g, "\\$&") + "%'"
  ).join(" OR ");
  if (unresolved.length > 0 && likeClauses.length < 3000) {
    const likeContact = `SELECT Id, Name FROM Contact WHERE ${likeClauses} LIMIT 50`;
    const likeAccount = `SELECT Id, Name, PersonContactId FROM Account WHERE ${likeClauses} LIMIT 50`;
    const [lc, la] = await Promise.all([
      runOne("Contact", likeContact),
      runOne("Account", likeAccount),
    ]);
    const likeRows = [...lc, ...la];
    for (const name of unresolved) {
      const row = pickBestRow(name, likeRows, 58);
      if (row) pushEntity(name, row);
    }
  }

  return Response.json({ entities });
}
