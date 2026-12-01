/** Populated fields on the account's assigned Salesforce record layout. */
export interface ProfileGroup {
  title: string;
  fields: { label: string; value: string }[];
}

type Field = { value: unknown; displayValue?: string | null };
type Item = { label?: string; layoutComponents?: { apiName?: string; componentType: string }[] };
type Layout = { sections: { heading?: string; layoutRows: { layoutItems: Item[] }[] }[] };
type LayoutResponse = {
  records: Record<string, { fields: Record<string, Field>; recordTypeId: string }>;
  layouts: { Account?: Record<string, { Full?: { View?: Layout } }> };
};

function layoutLabel(text:string) {
  return text.replace(/&(?:amp|quot|apos|lt|gt|nbsp|#\d+|#x[\da-f]+);/gi, entity => {
    const key = entity.slice(1,-1).toLowerCase();
    const named:Record<string,string> = {amp:"&",quot:'"',apos:"'",lt:"<",gt:">",nbsp:" "};
    if (key in named) return named[key]!;
    const code = key.startsWith("#x") ? parseInt(key.slice(2),16) : Number(key.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

function readable(field?: Field): string {
  if (!field || field.value == null) return "";
  if (field.displayValue) return field.displayValue;
  if (typeof field.value === "boolean") return field.value ? "Yes" : "No";
  if (typeof field.value === "number") return field.value.toLocaleString("en-US", {maximumFractionDigits: 8});
  if (typeof field.value === "string") return field.value.trim();
  const address = field.value as Record<string, unknown>;
  return [address.street, address.city, address.state, address.postalCode, address.country]
    .filter(value => typeof value === "string" && value).join(", ");
}

export function profileLayout(payload: LayoutResponse, id: string): ProfileGroup[] {
  const key = Object.keys(payload.records).find(key => key.slice(0,15) === id.slice(0,15));
  const record = key && payload.records[key];
  if (!record) throw Error("Account record missing from layout response");
  const types = payload.layouts.Account ?? {};
  const layout = (types[record.recordTypeId] ?? Object.values(types)[0])?.Full?.View;
  if (!layout) throw Error("Account layout unavailable");
  const seen = new Set(["Id", "Name"]);
  return layout.sections.flatMap(section => {
    const fields = section.layoutRows.flatMap(row => row.layoutItems.flatMap(item =>
      {
      const components = item.layoutComponents ?? [];
      if (components.some(c => c.apiName === "FirstName") && components.some(c => c.apiName === "LastName")) {
        const value = components.map(c => readable(record.fields[c.apiName ?? ""])).filter(Boolean).join(" ");
        components.forEach(c => { if (c.apiName) seen.add(c.apiName); });
        return value ? [{label:item.label || "Name",value}] : [];
      }
      return components.flatMap(component => {
        const api = component.apiName;
        if (!["Field","CompoundField"].includes(component.componentType) || !api || seen.has(api)) return [];
        const relationship = api.endsWith("Id") ? record.fields[api.slice(0,-2)] : undefined;
        const related = relationship?.value as {fields?:Record<string,Field>} | undefined;
        const value = readable(related?.fields?.Name) || readable(record.fields[api]);
        if (!value || /social security|tax identification|tax id|passport number|national id|driver.s license number/i.test(item.label ?? api)) return [];
        seen.add(api);
        return [{label:components.length > 1 ? api.replace(/([a-z])([A-Z])/g,"$1 $2") : item.label || api, value}];
      });
      }
    ));
    return fields.length ? [{title:layoutLabel(section.heading || "Account information"), fields:fields.map(field=>({...field,label:layoutLabel(field.label)}))}] : [];
  });
}
