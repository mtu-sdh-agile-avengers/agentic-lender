// Building blocks shared by the pages of AL-Web.
import React from 'react';
import {ChevronRight, Leaf} from 'lucide-react';

export const euro = value => new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(value);
export const formatPercent=fraction=>`${Math.round(fraction*100)}%`;
export const formatDate=iso=>new Intl.DateTimeFormat('en-IE',{day:'2-digit',month:'short',year:'numeric'}).format(new Date(iso));
export const formatDateTime=iso=>new Intl.DateTimeFormat('en-IE',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(iso));
export const riskPillClass=tier=>tier?`pill ${tier.toLowerCase()}`:'pill neutral';

export function Hero({eyebrow,title,subtitle,compact=false,className=''}){return <section className={`hero ${compact?'compact':''} ${className}`}><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{subtitle}</p></div><div className="botanical-mark" aria-hidden="true"><Leaf/><Leaf/><Leaf/></div></section>}
export function Card({title,icon:Icon,action,onAction,children,className=''}){return <section className={`card ${className}`}><header>{title&&<h2>{Icon&&<span className="icon-chip"><Icon size={18}/></span>}{title}</h2>}{action&&<button className="text-link" onClick={onAction}>{action}<ChevronRight size={15}/></button>}</header>{children}</section>}
export function KeyValueGrid({data}){return <dl className="kv-grid">{data.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
export function MetricCard({icon:Icon,label,value,delta}){return <Card><div className="metric-card"><span className="icon-chip"><Icon size={19}/></span><span>{label}</span><strong>{value}</strong><small>{delta}</small></div></Card>}

// Saves a downloaded file the way a normal download link does.
export function saveFile(blob,fileName){
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download=fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
