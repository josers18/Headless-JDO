import Link from "next/link";

export function SignInBanner() {
  return <div className="study-activation"><header><div className="identity"><span className="wordmark"><i aria-hidden/>Horizon</span></div></header>
    <main><div className="mast"><h1>Your relationship workspace</h1></div><section className="feature">
      <p>Connect your Salesforce account to review your book, prepare for meetings, and act on recent client events.</p>
      <div className="actions"><Link className="primary" href="/api/connect">Activate Horizon</Link></div>
    </section></main></div>;
}
