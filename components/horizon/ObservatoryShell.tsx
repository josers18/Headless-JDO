"use client";

import { modelSections, parseModelPreferences, type ModelPreferences } from "@/lib/sectionModels";
import { telemetryRuntime } from "@/lib/telemetryRuntime";
import { StudyGlyph } from "@/components/horizon/StudyGlyph";
import { ClientDetailSheet } from "./ClientDetailSheet";
import Script from "next/script";

import { LiveModelTelemetry } from "./LiveModelTelemetry";
import { bedrockProvider } from "@/lib/bedrockProviders";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { WorkspaceAsk } from "./WorkspaceAsk";
import { PortfolioSwitcher } from "./PortfolioSwitcher";
import { UserMenu } from "./UserMenu";

export type WorkspaceMode = "horizon" | "coworker" | "models";
const labels = {
  horizon: "Amazon Bedrock",
  coworker: "Coworker · Search Agent",
  models: "Agentforce Models API",
};
const runtimeShortcuts = [
  { mode: "horizon", asset: "amazon" },
  { mode: "coworker", asset: "agentforce" },
  { mode: "models", asset: "salesforce" },
] as const;

async function fetchModels(signal?: AbortSignal): Promise<{id:string;label:string}[]> {
  const response = await fetch("/api/agent/conversation", {signal});
  const body = await response.json();
  if (!response.ok) throw Error(body.error || "Could not load Salesforce models.");
  return body.models;
}

const pages = [
  { href: "/", name: "Today", mark: "brief" },
  { href: "/ask", name: "Ask My Data", mark: "ask" },
  { href: "/analyze", name: "Analyze", mark: "pipeline" },
] as const;
export function ObservatoryShell({
  mode,
  bedrockChoices,
  model,
  banker,
  children,
}: {
  mode: WorkspaceMode;
  bedrockChoices:string[];
  model: string;
  banker: { name: string; email: string };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [telemetry,setTelemetry] = useState(false);
  const closeTelemetry=useCallback(()=>setTelemetry(false),[]);
  const [menu,setMenu] = useState(false);
  const [profile, setProfile] = useState<{ id: string; name: string } | null>(
    null,
  );
  useEffect(() => {
    function openRecord(e: MouseEvent) {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        !(e.target instanceof Element)
      )
        return;
      const link = e.target.closest<HTMLAnchorElement>("a[href]");
      if (
        !link ||
        link.closest("[data-horizon-overlay]") ||
        /open in salesforce|view in salesforce/i.test(link.textContent || "")
      )
        return;
      const id = link.pathname.match(
        /^\/lightning\/r\/(?:Account|Contact)\/((?:001|003)[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?)\/view$/,
      )?.[1];
      if (id) {
        e.preventDefault();
        setProfile({ id, name: link.textContent?.trim() || "" });
      }
    }
    document.addEventListener("click", openRecord);
    return () => document.removeEventListener("click", openRecord);
  }, []);
  const settings = useRef<HTMLDialogElement>(null);
  const [models, setModels] = useState<{ id: string; label: string }[]>([]);
  const [chosen, setChosen] = useState(mode);
  const [choice, setChoice] = useState(model);
  const [prefs,setPrefs] = useState<ModelPreferences>(()=>parseModelPreferences());
  const options=chosen==="models"?models:bedrockChoices.map(id=>({id,label:id}));
  const optionNodes = options.map(m => <option key={m.id} value={m.id}>{m.label}</option>);
  const providerNames = [...new Set(bedrockChoices.map(id => bedrockProvider(id) ?? "Other"))];
  const modelOptions = chosen === "models" ? optionNodes : providerNames.map(provider =>
    <optgroup key={provider} label={provider}>{bedrockChoices.filter(id => (bedrockProvider(id) ?? "Other") === provider)
      .map(id => <option key={id} value={id}>{id}</option>)}</optgroup>);
  function readPrefs(runtime:WorkspaceMode) {
    const value=document.cookie.split("; ").find(cookie=>cookie.startsWith("hz-models-"+runtime+"="));
    return parseModelPreferences(value ? decodeURIComponent(value.slice(value.indexOf("=")+1)) : "");
  }
  function selectRuntime(runtime:WorkspaceMode) {
    const saved=readPrefs(runtime);
    setChosen(runtime);setPrefs(saved);setError("");
    setChoice(saved.general || (runtime==="models"?model:(bedrockChoices[0] ?? "")));
  }
  const [error, setError] = useState("");
  function openSettings() {
    selectRuntime(mode);
    setError("");
    settings.current?.show();
  }
  useEffect(() => {
    document.body.dataset.panelLayout = document.documentElement.dataset.detailLayout =
      localStorage.getItem("hz-detail-layout") || "side";
  }, []);
  useEffect(() => {
    if (chosen !== "models") return;
    const controller = new AbortController();
    fetchModels(controller.signal)
      .then(available => {
        setModels(available);
        setChoice(value => available.some(m => m.id === value) ? value : available[0]?.id || "");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [chosen]);
  const [switching,setSwitching] = useState<WorkspaceMode | null>(null);
  const [tip,setTip] = useState<{name:string;left:number;top:number} | null>(null);
  function showRuntimeName(button:HTMLButtonElement,name:string) {
    const bounds=button.getBoundingClientRect();
    setTip({name,left:Math.min(bounds.right+8,window.innerWidth-195),top:Math.max(4,bounds.top)});
  }
  async function quickSwitch(target:WorkspaceMode) {
    if (switching || target===mode) return;
    setSwitching(target);
    const saved = readPrefs(target);
    let general = saved.general;
    try {
      if (target==="horizon" && !bedrockChoices.includes(general)) general=bedrockChoices[0] || "";
      if (target==="models") {
        const available = models.length ? models : await fetchModels(AbortSignal.timeout(10000));
        general = [saved.general,model].find(id=>available.some(m=>m.id===id)) || available[0]?.id || "";
        if (!general) throw Error("No Salesforce models are available for this connection.");
      }
      applyRuntime(target,{...saved,general});
    } catch(e) {
      setSwitching(null);
      setMenu(false);
      selectRuntime(target);
      setError(e instanceof Error ? e.message : "Could not switch runtime.");
      settings.current?.show();
    }
  }
  function applyRuntime(target:WorkspaceMode,next:ModelPreferences) {
    const configChanged=target!=="coworker" && JSON.stringify(readPrefs(target))!==JSON.stringify(next);
    const switched = configChanged || telemetryRuntime(mode,model) !== telemetryRuntime(target,next.general || model);
    for (const [key, val] of [
      ...(switched ? [["hz-telemetry-run", crypto.randomUUID()]] : []),
      ["hz-runtime", target],
      ...(target!=="coworker" ? [["hz-models-"+target,JSON.stringify(next)]] : []),
      ...(target==="models" ? [["hz-model",next.general]] : []),
    ] as const)
      document.cookie =
        key +
        "=" +
        encodeURIComponent(val) +
        "; Path=/; SameSite=Lax; Max-Age=2592000" +
        (location.protocol === "https:" ? "; Secure" : "");
    const url = new URL(location.href);
    url.searchParams.delete("runtime");
    location.assign(url.href);
  }
  return (
    <div className="obs-shell">
      {profile && (
        <ClientDetailSheet
          clientId={profile.id}
          clientName={profile.name}
          onClose={() => setProfile(null)}
        />
      )}
      <header className="study-header">
        <button className="workspace-toggle" aria-label="Open workspace navigation" aria-expanded={menu} aria-controls="workspace-nav" onClick={() => setMenu(!menu)}>☰</button>
        <div className="identity"><span className="bank">Horizon</span><span className="wordmark"><i aria-hidden/>Horizon</span></div>
        <nav id="workspace-nav" aria-label="Workspace" className={menu ? "expanded" : undefined}>
          {pages.map(({ href,name,mark }) => <button key={href} aria-current={(href === "/" ? pathname === "/" : pathname.startsWith(href)) ? "page" : undefined}
            onClick={() => {setMenu(false);router.push(href as "/" | "/ask" | "/analyze");}}><StudyGlyph kind={mark}/>{name}</button>)}
          <div className="runtime-shortcuts" role="group" aria-label="Runtime">
            <span aria-hidden="true">Runtime</span>
            {runtimeShortcuts.map(({mode:target,asset})=>(
              <button key={target} type="button" onMouseEnter={e=>showRuntimeName(e.currentTarget,labels[target])} onMouseLeave={()=>setTip(null)}
                onFocus={e=>showRuntimeName(e.currentTarget,labels[target])} onBlur={()=>setTip(null)} onKeyDown={e=>{if(e.key==="Escape")setTip(null);}} aria-label={labels[target]}
                aria-pressed={mode===target} disabled={switching!==null} onClick={()=>void quickSwitch(target)}>
                {switching===target ? <Loader2 size={16} className="animate-spin" aria-hidden/> : <img src={"/providers/"+asset+".svg"} alt="" width={28} height={28}/>}
              </button>
            ))}
          </div>
          <button className="rail-utility" data-feed-open onClick={() => setMenu(false)}><StudyGlyph kind="signals"/>Live feed</button>
          <button data-open-telemetry aria-expanded={telemetry} aria-controls="site-telemetry" onClick={() => {setMenu(false);setTelemetry(v=>!v);}}><StudyGlyph kind="pipeline"/>Telemetry</button>
          <button aria-label="Settings" onClick={() => {setMenu(false);openSettings();}}><span className="cog" aria-hidden="true">⚙</span>Settings</button>
        </nav>
        <div className="controls"><PortfolioSwitcher/><WorkspaceAsk runtime={mode} label={labels[mode]} />
          <button data-theme-open aria-label="Theme and branding">Theme</button><UserMenu bankerName={banker.name} bankerEmail={banker.email}/></div>
      </header>
      {tip && <span role="tooltip" className="runtime-name-tip" style={{left:tip.left,top:tip.top}}>{tip.name}</span>}
      {children}
      <dialog
        ref={settings}
        className="obs-dialog"
        aria-label="Workspace settings"
      >
        <div className="drawerhead"><form method="dialog"><button className="drawer-x" aria-label="Close settings">×</button></form></div>
        <h2>Workspace settings</h2>
        <fieldset>
          <legend>Runtime</legend>
          {Object.entries(labels).map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                checked={chosen === value}
                onChange={() => selectRuntime(value as WorkspaceMode)}
              />{" "}
              {label}
            </label>
          ))}
        </fieldset>
        {chosen !== "coworker" && <fieldset className="section-models">
          <legend>Model routing</legend>
          <label>General model
            <select aria-label="General model" value={choice} onChange={e=>setChoice(e.target.value)}>
              {modelOptions}
            </select>
          </label>
          <label><input type="checkbox" checked={!prefs.individual} onChange={e=>setPrefs({...prefs,individual:!e.target.checked})}/> Use this model for every section</label>
          {prefs.individual && Object.entries(modelSections).map(([key,label])=><label key={key}>{label}
            <select aria-label={label} value={prefs.overrides[key] || ""} onChange={e=>{
              const overrides={...prefs.overrides};
              if(e.target.value) overrides[key]=e.target.value; else delete overrides[key];
              setPrefs({...prefs,overrides});
            }}>
              <option value="">Use general model</option>
              {modelOptions}
            </select>
          </label>)}
        </fieldset>}
        {error && (
          <p role="alert">
            {error} <a href="/api/agent/connect">Reconnect</a>
          </p>
        )}
        <button
          className="primary"
          disabled={chosen === "models" && !models.some((m) => m.id === choice)}
          onClick={()=>applyRuntime(chosen,{...prefs,general:choice})}
        >
          Apply runtime
        </button>

      </dialog>
      <dialog
        id="brand-dialog"
        className="obs-dialog"
        aria-label="Theme and branding"
      >
        <div className="drawerhead"><form method="dialog"><button className="drawer-x" aria-label="Close theme panel">×</button></form></div>
        <h2>Theme library</h2>
        <div id="brand-content" />
        <p id="brand-message" role="status" />
      </dialog>
      <LiveModelTelemetry runtimeLabel={labels[mode]} open={telemetry} close={closeTelemetry}/>
      <aside id="backend-feed" hidden aria-label="Live feed">
        <div className="feed-head"><h2>Live feed</h2><button type="button" className="drawer-x" data-feed-close aria-label="Close live feed">×</button></div>
        <div id="feed-list" />
      </aside>
      <Script src="/observatory/brand.js" strategy="afterInteractive" />
    </div>
  );
}
