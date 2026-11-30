import { cookies } from "next/headers";
import { createHmac } from "node:crypto";

export type PortfolioOwner = {id:string;name:string};
export const portfolioCookie="hz-portfolio";
export const userIdPattern=/^005[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/;

export function encodePortfolio(actor:string,owner:PortfolioOwner) {
  const payload=Buffer.from(JSON.stringify([actor,owner.id,owner.name])).toString("base64url");
  const signature=createHmac("sha256",process.env.SF_CLIENT_SECRET!).update(payload).digest("base64url");
  return payload+"."+signature;
}

export async function selectedPortfolio(actor?:string):Promise<PortfolioOwner|null> {
  if (!actor) return null;
  const value=(await cookies()).get(portfolioCookie)?.value;
  if (!value) return null;
  try {
    const [saved,id,name]=JSON.parse(Buffer.from(value.split(".")[0]!,"base64url").toString());
    if(saved===actor && userIdPattern.test(id) && typeof name==="string" && encodePortfolio(actor,{id,name})===value)
      return {id,name};
  } catch { /* Discard an invalid or expired selection. */ }
  return null;
}
