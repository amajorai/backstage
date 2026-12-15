import type { ReactNode } from "react";
import "./house-notes.css";

/**
 * The parts every long-form page of the site shares (privacy, credits):
 * a velvet head with its title, numbered scenes, paper ledgers and billing
 * lists with dotted leaders.
 */

export function HouseHead({
  aside,
  children,
  eyebrow,
  lead,
  title,
}: {
  /** What stands beside the title on a wide screen. */
  aside?: ReactNode;
  /** What sits under the head, still on the velvet. */
  children?: ReactNode;
  eyebrow: string;
  lead: ReactNode;
  title: ReactNode;
}) {
  return (
    <section className="hn-head bh-velvet bh-on-velvet">
      <span aria-hidden="true" className="hn-spot" />
      <div className="bh-wrap hn-head-grid" data-aside={aside ? "" : undefined}>
        <div className="hn-head-copy">
          <span className="bh-eyebrow">{eyebrow}</span>
          <h1 className="bh-display hn-title">{title}</h1>
          <div className="bh-lead hn-lead">{lead}</div>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** One numbered part of a long page, with its own anchor. */
export function Scene({
  children,
  id,
  index,
  title,
}: {
  children: ReactNode;
  id: string;
  index: number;
  title: string;
}) {
  return (
    <section className="hn-scene" id={id}>
      <span className="bh-sign hn-scene-no">Scene {index}</span>
      <h2 className="bh-display hn-scene-title" id={`${id}-title`}>
        {title}
      </h2>
      <div className="hn-prose">{children}</div>
    </section>
  );
}

/** The programme: a sticky list of the scenes on the page. */
export function Programme({
  scenes,
}: {
  scenes: readonly (readonly [id: string, label: string])[];
}) {
  return (
    <nav aria-label="On this page" className="hn-programme">
      <span className="bh-sign hn-programme-title">In this programme</span>
      <ol>
        {scenes.map(([id, label], index) => (
          <li key={id}>
            <a href={`#${id}`}>
              <span className="bh-display hn-programme-no">{index + 1}</span>
              <span>{label}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

type Row = readonly [ReactNode, ReactNode, ReactNode];

/** A paper ledger: one row per item, three short columns. */
export function Ledger({
  caption,
  head,
  rows,
}: {
  /** What the table lists, for screen readers. */
  caption: string;
  head: readonly [string, string, string];
  rows: readonly Row[];
}) {
  return (
    <div className="hn-ledger">
      <table>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map((cell) => (
              <th className="bh-sign" key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list that never reorders
            <tr key={index}>
              <th scope="row">{row[0]}</th>
              <td data-label={head[1]}>{row[1]}</td>
              <td data-label={head[2]}>{row[2]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A name, a dotted leader and a value, the way a programme bills its cast. */
export type Billing = readonly [name: string, value: string, url: string];

export function BillingList({
  items,
  title,
}: {
  items: readonly Billing[];
  title: string;
}) {
  return (
    <div className="hn-billing">
      <h3 className="bh-sign">{title}</h3>
      <ul>
        {items.map(([name, value, url]) => (
          <li key={name}>
            <a href={url} rel="noopener" target="_blank">
              <span className="hn-bill-name">{name}</span>
              <span aria-hidden="true" className="hn-bill-dots" />
              <span className="hn-bill-value">{value}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
