import { crmRows, invoke, withIndependentRead } from "@/lib/mcp/jdoOperations";

interface AccountGraph {
  ssot__Id__c?: string;
  ssot__Name__c?: string;
  UnifiedLinkssotAccountAcc__dlm?: Array<{ SourceRecordId__c?: string; UnifiedRecordId__c?: string }>;
  ssot__Opportunity__dlm?: Array<{ ssot__CustomerAccountId__c?: string; ssot__Id__c?: string }>;
}

function graphRecord(blob: unknown): AccountGraph {
  if (typeof blob !== "string") throw Error("Invalid account graph record.");
  try {
    return JSON.parse(blob);
  } catch {
    return JSON.parse(blob.replace(/&quot;|&#34;/g, '"').replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
  }
}

export async function readAccountGraph(token: string, accountId: string, signal: AbortSignal) {
  if (!/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(accountId)) throw Error("Invalid account ID.");
  const body = await invoke("data.data360", "execute", { toolName: "d360_datagraph_lookup",
    paramsJson: JSON.stringify({ dataGraphEntityName: "Account_DataGraph", dataspace: "default",
      lookupKeys: "[ssot__Account__dlm.ssot__Id__c=" + accountId + "]", noCache: true }),
  }, token, signal) as { data?: Array<{ json_blob__c?: string }> };
  if (!Array.isArray(body?.data)) throw Error("Unexpected account graph response.");
  if (!body.data.length) return ["No graph identity matched this Salesforce account."];
  const sameAccount = (id: unknown) => typeof id === "string" && id.slice(0,15) === accountId.slice(0,15);
  const matches = body.data.map(record => graphRecord(record.json_blob__c)).filter(record => sameAccount(record?.ssot__Id__c));
  const [record] = matches;
  if (!record || matches.length !== 1) return ["The graph did not identify one matching account."];
  const unifiedIds = new Set((record.UnifiedLinkssotAccountAcc__dlm ?? []).filter(link =>
    sameAccount(link.SourceRecordId__c) && link.UnifiedRecordId__c).map(link => link.UnifiedRecordId__c));
  const items = [record.ssot__Name__c || "Matching account found",
    unifiedIds.size === 1 ? "Linked to one unified account." : unifiedIds.size ? "Multiple unified account identities found." : "No linked unified identity."];
  if (Array.isArray(record.ssot__Opportunity__dlm)) {
    const ids = new Set(record.ssot__Opportunity__dlm.filter(row => sameAccount(row.ssot__CustomerAccountId__c) && row.ssot__Id__c)
      .map(row => row.ssot__Id__c));
    items.push(ids.size + (ids.size === 1 ? " linked opportunity" : " linked opportunities") + " in the graph.");
  }
  return items;
}

/** Only use graph evidence after the signed-in banker can read the linked CRM account. */
export async function graphEvidence(token: string, accountId: string, visibleAccount = false) {
  if (!/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(accountId)) return [];
  const signal = AbortSignal.timeout(3500);
  try {
    return await withIndependentRead(async () => {
      const id = visibleAccount ? accountId : (await crmRows<{Id:string}>(token,
      `SELECT Id FROM Account WHERE Id='${accountId}' LIMIT 1`, signal))[0]?.Id;
      return id ? await readAccountGraph(token, id, signal) : [];
    });
  } catch {
    return []; // Optional enrichment must not suppress the visible CRM records.
  }
}
