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
      (item.layoutComponents ?? []).flatMap(component => {
        const api = component.apiName;
        if (!["Field","CompoundField"].includes(component.componentType) || !api || seen.has(api)) return [];
        const value = readable(record.fields[api]);
        if (!value || /social security|tax identification|tax id|passport number|national id|driver.s license number/i.test(item.label ?? api)) return [];
        seen.add(api);
        return [{label:item.label || api, value}];
      })
    ));
    return fields.length ? [{title:section.heading || "Account information", fields}] : [];
  });
}
