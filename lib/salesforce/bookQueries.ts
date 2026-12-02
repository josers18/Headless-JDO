import { crmRows } from "@/lib/mcp/jdoOperations";
import { ensureFreshToken } from "./token";
import { RuntimeAccessError } from "./runtimeGrant";

import { selectedPortfolio } from "./portfolioOwner";

type BookRow = Record<string,unknown> & {
  Id:string; OwnerId:string; WhatId?:string; Account?:{Name:string}; What?:{Name:string};
  LastModifiedDate:string;
};

export async function bookQueries(build: (user: string) => string[]) {
  const banker = await ensureFreshToken();
  if (!banker?.user_id || !/^005\w{12}(?:\w{3})?$/.test(banker.user_id))
    throw new RuntimeAccessError(401, "Sign in to read your book.");
  const queries = build((await selectedPortfolio(banker.user_id))?.id ?? banker.user_id);
  return Promise.all(queries.map(async soql => {
    const start = Date.now();
    const call = {server:"platform.sobject-reads",tool:"soqlQuery",soql};
    try {
      const records = await crmRows<BookRow>(banker.access_token, soql);
      return {records,call:{...call,durationMs:Date.now()-start,rows:records.length,status:"ok" as const}};
    } catch {
      return {records:[],call:{...call,durationMs:Date.now()-start,rows:0,status:"error" as const}};
    }
  }));
}
