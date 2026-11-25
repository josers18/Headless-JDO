import { bookQueries } from "@/lib/salesforce/bookQueries";
import { RuntimeAccessError } from "@/lib/salesforce/runtimeGrant";

export async function GET() {
  try {
    const results = await bookQueries(user => [
      "SELECT Id,Name,StageName,AccountId,Account.Name,LastModifiedDate FROM Opportunity WHERE Account.OwnerId='"+user+"' ORDER BY LastModifiedDate DESC LIMIT 8",
      "SELECT Id,Subject,Status,Priority,AccountId,Account.Name,LastModifiedDate FROM Case WHERE Account.OwnerId='"+user+"' ORDER BY LastModifiedDate DESC LIMIT 8",
      "SELECT Id,Subject,Status,Priority,WhatId,What.Name,LastModifiedDate FROM Task WHERE OwnerId='"+user+"' ORDER BY LastModifiedDate DESC LIMIT 8"
    ]);
    const signals = results.flatMap(({records},i) => records.map(r => ({
      id:r.Id, client_id:r.AccountId ?? (r.WhatId?.startsWith("001") ? r.WhatId : undefined),
      client_name:r.Account?.Name ?? (r.WhatId?.startsWith("001") ? r.What?.Name : undefined),
      timestamp:r.LastModifiedDate, summary:[r.Name ?? r.Subject,r.StageName ?? r.Status].filter(Boolean).join(" · "),
      kind:["kpi","risk","engagement"][i], severity:r.Priority==="High"?"high":"low", source:"salesforce_crm"
    }))).sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp)).slice(0,16);
    return Response.json({result:JSON.stringify({signals}),calls:results.map(r=>r.call)}, {headers:{"Cache-Control":"private, no-store"}});
  } catch(e) {
    return Response.json({error:"Could not read CRM activity."},{status:e instanceof RuntimeAccessError ? e.status : 502});
  }
}
