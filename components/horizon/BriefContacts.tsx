"use client";
import { useEffect, useState } from "react";
export function BriefContacts({id,onOpen}:{id:string;onOpen:(id:string,name:string)=>void}) {
  const [rows,setRows]=useState<{Id:string;Name:string;Title?:string}[]|null>(null);
  const [error,setError]=useState(false);
  useEffect(()=>{
    const ctrl=new AbortController();
    setRows(null);setError(false);
    fetch("/api/book-contacts?id="+encodeURIComponent(id),{signal:ctrl.signal})
      .then(async r=>{if(!r.ok) throw Error();setRows((await r.json()).contacts);})
      .catch(()=>{if(!ctrl.signal.aborted)setError(true);});
    return ()=>ctrl.abort();
  },[id]);
  return <section aria-label="Related contacts"><h3>Contacts</h3>{error?"Contacts unavailable.":!rows?"Loading contacts…":!rows.length?"No contacts found.":<ul>{rows.map(c=><li key={c.Id}><button className="profile-link" onClick={()=>onOpen(c.Id,c.Name)}>{c.Name}</button> {c.Title}</li>)}</ul>}</section>;
}
