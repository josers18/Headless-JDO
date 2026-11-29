export const modelSections: Record<string,string> = {
  brief:"Morning brief",pulse:"Portfolio pulse","pulse-strip":"Book overview",priority:"Priority queue",
  arc:"Today’s arc",drafts:"Pre-drafted actions",insights:"Section insights",client:"Customer profile",
  prep:"Prepare a call",ask:"Ask Horizon","ask-data":"Ask My Data",analyze:"Analyze",
  "Thread title":"Thread title","Follow-up suggestions":"Follow-up suggestions","Chart selection":"Chart selection",
  "Chart data extraction":"Chart data extraction","approved-action":"Approved actions",
};
export type ModelPreferences = {general:string; individual:boolean; overrides:Record<string,string>};
export function parseModelPreferences(raw?:string):ModelPreferences {
  let prefs;
  try { prefs=JSON.parse(raw || "{}"); } catch { prefs={}; }
  const valid=(id:unknown):id is string => typeof id==="string" && /^[\w.:-]{1,200}$/.test(id);
  const overrides:Record<string,string>={};
  for(const section of Object.keys(modelSections)) {
    const id=prefs?.overrides?.[section];
    if(valid(id)) overrides[section]=id;
  }
  return {general:valid(prefs?.general)?prefs.general:"",individual:prefs?.individual===true,overrides};
}
export function effectiveModel(prefs:ModelPreferences,section?:string) {
  return (section && prefs.individual && prefs.overrides[section]) || prefs.general;
}
