import { Building2, Fingerprint, Layers, MapPin, ShieldCheck, type LucideIcon } from "lucide-react";
import type { ProfileGroup } from "@/lib/salesforce/profileRecord";

type Fact = ProfileGroup["fields"][number];

function Chapter({title, icon:Icon, children}:{title:string; icon:LucideIcon; children:React.ReactNode}) {
  return <section className="dossier-chapter">
    <h4><Icon size={18} aria-hidden="true"/>{title}</h4>{children}
  </section>;
}

function Facts({fields}:{fields:Fact[]}) {
  return <dl className="dossier-facts">{fields.map((field,i)=><div key={i}>
    <dt>{field.label}</dt><dd>{field.value}</dd>
  </div>)}</dl>;
}

export function AccountDetails({groups}:{groups:ProfileGroup[]}) {
  const agencies = new Map<string,Fact[]>();
  const addresses = new Map<string,Map<string,string>>();
  const reference:Fact[] = [];
  const chapters = groups.map(group=>{
    const fields:Fact[] = [];
    for (const field of group.fields) {
      const agency = /^(S&P|Moody['’]s|Fitch|D&B|Experian|Equifax)\s+(.+)$/i.exec(field.label);
      const address = /^(Billing|Shipping|Mailing|Other)\s+(Street|City|State(?:\/Province)?|Postal Code|Zip\/Postal Code|Country)$/i.exec(field.label);
      if (agency) {
        const name = agency[1]!;
        const metrics = agencies.get(name) ?? [];
        metrics.push({label:agency[2]!,value:field.value});
        agencies.set(name,metrics);
      } else if (address) {
        const name = address[1]!;
        const parts = addresses.get(name) ?? new Map<string,string>();
        const key = address[2]!.toLowerCase().replace("state/province","state").replace("zip/postal code","postal code");
        parts.set(key,field.value);
        addresses.set(name,parts);
      } else if (/^system information$/i.test(group.title) || /^unified\s*profile\s*id$|^last unified id update$/i.test(field.label)) {
        reference.push(field);
      } else {
        fields.push(field);
      }
    }
    return {...group,fields};
  }).filter(group=>group.fields.length);

  return <section className="record-panel account-dossier"><h3>Account details</h3>
    {chapters.map((group,i)=><Chapter key={i} title={group.title} icon={i===0 ? Building2 : Layers}><Facts fields={group.fields}/></Chapter>)}
    {agencies.size>0 && <Chapter title="Credit ratings and scores" icon={ShieldCheck}>
      <div className="dossier-agencies">{Array.from(agencies,([agency,metrics])=><div className="dossier-agency" key={agency}>
        <h5>{agency}</h5><Facts fields={metrics}/>
      </div>)}</div>
    </Chapter>}
    {addresses.size>0 && <Chapter title="Addresses" icon={MapPin}>
      <div className="dossier-addresses">{Array.from(addresses,([label,parts])=><div key={label}>
        <h5>{label} address</h5><address>{[
          parts.get("street"),
          [parts.get("city"),[parts.get("state"),parts.get("postal code")].filter(Boolean).join(" ")].filter(Boolean).join(", "),
          parts.get("country"),
        ].filter(Boolean).join("\n")}</address>
      </div>)}</div>
    </Chapter>}
    {reference.length>0 && <Chapter title="Record information" icon={Fingerprint}><Facts fields={reference}/></Chapter>}
  </section>;
}
