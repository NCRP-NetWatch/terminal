import { NODES } from "../../access.js";
import { countStrip, element, part, writeTo } from "../../ui/dom.js";
import { renderViews } from "../../ui/navigation.js";
import { agentNode, caseNode, dayTicks, factsOf, instantOf, missionNode, nowIn } from "../../ui/projected.js";
import { createProjection } from "../../ui/projection.js";
import { rowsIf } from "../../db.js";
import { agreementCode, isActive, reviewDue } from "../../rules/agreements.js";
import { isOpen, orderCode, orderTitle } from "../../rules/armory.js";
import { ACTIVE, MISSION_ENDS } from "../../rules/bridewell.js";
import { CASE_READERS, CASE_STATUS } from "../../rules/cases.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { formatList, plural, titleCase } from "../../rules/format.js";

const VIEWS = [{ id: "time", label: "Timeline" }, { id: "people", label: "Responsibility" }];
const UNASSIGNED = "open-lead";
const GATHER = 80;
const officeOf = (id) => NODES.find((node) => node.id === id);

export function createOverview({ rootEl, rpc, can, sees, peer, ensure, openRecord, openCase, personnel, affairs, commissionCases }) {
  const viewsEl = part(rootEl, "views");
  const statsEl = part(rootEl, "stats");
  const projection = createProjection({ label: "Office overview", emptyText: "No open work you may read." });
  let view = VIEWS[0].id;
  let orders = [];
  let ready = false;
  let notice = "";
  let loadId = 0;
  let timer;
  const statusEl = element("p", "status-line");
  const say = writeTo(statusEl);
  statusEl.setAttribute("role", "status");
  part(rootEl, "body").append(statusEl, projection.el);

  function workOf() {
    const intel = peer("watchtower").intel;
    const field = peer("bridewell").field();
    const cases = [...new Map([...(sees("watchtower.refer") ? intel.cases() : []), ...commissionCases()].map((item) => [item.id, item])).values()].filter((item) => item.status !== CASE_STATUS.CLOSED);
    const missions = field.missions.filter(({ status }) => !MISSION_ENDS.includes(status));
    const wanted = field.wanted.filter((entry) => entry.status === ACTIVE && entry.target);
    return [
      ...cases.map((item) => ({ node: item.node, lead: item.lead, name: item.lead_name, from: item.created_at, until: item.due_on, record: caseNode(item, { open: () => openCase(item.id), ...(item.overdue && { tone: "danger" }) }), links: item.links.map(({ id, reason }) => ({ to: `case-${id}`, kind: "shared", words: ["Linked cases", "Linked cases"], note: reason })) })),
      ...missions.map((mission) => ({ node: "bridewell", lead: mission.lead, name: mission.lead_name, from: mission.starts_at, record: missionNode(mission, { open: () => openRecord(mission.id, "bridewell", "missions") }), links: mission.case_id ? [{ from: `case-${mission.case_id}`, to: `mission-${mission.id}`, kind: "sequence", words: ["Missions", "Follows from"] }] : [] })),
      ...wanted.map((entry) => ({ node: "bridewell", led: false, from: entry.issued_at, record: { id: `wanted-${entry.id}`, glyph: "runner", name: entry.target.name, code: entry.code, detail: `Most Wanted · ${entry.priorityOf.label}`, tone: "danger", text: entry.reason, open: () => openRecord(entry.id, "bridewell", "wanted"), openLabel: "Open Most Wanted entry" }, links: entry.case_id ? [{ from: `case-${entry.case_id}`, to: `wanted-${entry.id}`, kind: "associate", words: ["Most Wanted", "Wanted in"] }] : [] })),
      ...affairs.rows().filter(isActive).map((row) => ({ node: "commission", lead: row.lead, name: row.lead_name, from: row.effective_on ?? row.review_on, until: row.effective_on && row.review_on, record: { id: `agreement-${row.id}`, glyph: "paper", name: row.title, code: agreementCode(row.id), detail: row.party, tone: reviewDue(row) ? "warning" : undefined, facts: factsOf([["In force from", row.effective_on && getWorldDateLabel(row.effective_on)], ["Review by", row.review_on && getWorldDateLabel(row.review_on)]]), open: () => openRecord(row.id, "commission", "external"), openLabel: "Open agreement" }, links: [] })),
      ...orders.filter(isOpen).map((order) => ({ node: "depot", lead: order.assigned_to, name: order.assignee_name, from: order.opened_at, record: { id: `order-${order.id}`, glyph: "item", icon: "workshop", name: orderTitle(order), code: orderCode(order), detail: [orderCode(order), titleCase(order.kind)].join(" · "), text: order.details, open: () => openRecord(order.id, "depot", "workshop"), openLabel: "Open work order" }, links: [] }))
    ];
  }

  const linksOf = (work) => work.flatMap(({ record, links }) => links.map((link) => ({ from: record.id, ...link })));
  const inOrder = (work) => NODES.filter(({ id }) => work.some((entry) => entry.node === id));

  function timeline(work) {
    const dated = work.filter(({ from }) => from);
    const stamps = dated.flatMap(({ from, until }) => [from, until]).filter(Boolean);
    const undated = work.length - dated.length;
    return {
      layout: "lanes",
      lanes: inOrder(dated).map((node) => ({ label: node.title, icon: node.icon, nodes: dated.filter((entry) => entry.node === node.id).map(({ record, from, until }) => ({ ...record, at: instantOf(from), until: instantOf(until || undefined) })) })),
      links: linksOf(dated), ticks: dayTicks(stamps), now: stamps.length ? nowIn(stamps) : undefined,
      note: undated ? `${plural(undated, "record")} without a date ${undated === 1 ? "is" : "are"} shown under Responsibility.` : "",
      names: { runner: "Most Wanted", paper: "Agreement", item: "Work order", shared: "Linked cases", associate: "Wanted in the case", sequence: "Mission from a case" }
    };
  }

  function responsibility(work) {
    const led = work.filter((entry) => entry.led !== false);
    const held = Map.groupBy(led, ({ lead }) => lead ?? "");
    const idOf = (entry) => entry.lead ? `agent-${entry.lead}` : UNASSIGNED;
    return {
      layout: "columns",
      columns: [
        { id: "people", label: "Responsible", nodes: [...held].toSorted(([a, one], [b, two]) => Boolean(a) - Boolean(b) || two.length - one.length).map(([id, entries]) => id
          ? agentNode({ user_id: id, agent_name: entries[0].name }, { detail: plural(entries.length, "open record"), open: personnel.canOpen(id) ? () => void personnel.open(id) : undefined })
          : { id: UNASSIGNED, glyph: "open", name: "Unassigned", detail: plural(entries.length, "open record"), tone: "warning" }) },
        { id: "work", label: "Open work", nodes: led.map(({ record }) => record) },
        { id: "nodes", label: "NODE", nodes: inOrder(led).map((node) => ({ id: `office-${node.id}`, glyph: "office", icon: node.icon, name: node.title, code: node.code, size: "lead" })) }
      ],
      links: led.flatMap((entry) => [
        { from: idOf(entry), to: entry.record.id, kind: entry.lead ? "assigned" : "suspected", tone: entry.lead ? undefined : "warning", words: ["Responsible for", "Responsible"] },
        { from: entry.record.id, to: `office-${officeOf(entry.node).id}`, kind: "associate", words: ["Held by", "Open work"] }
      ]),
      names: { paper: "Agreement", item: "Work order", office: "NODE", associate: "Held by the NODE", suspected: "No one assigned", assigned: "Responsible", open: "Unassigned" }
    };
  }

  function render() {
    renderViews(viewsEl, VIEWS, { activeId: view, onSelect: (id) => { view = id; draw(); } });
    draw();
  }

  function draw() {
    if (!ready) return;
    const work = workOf();
    countStrip([...inOrder(work).map((node) => [node.title, work.filter((entry) => entry.node === node.id).length]), ["Unassigned", work.filter((entry) => entry.led !== false && !entry.lead).length]], statsEl);
    projection.draw({ ...(view === "time" ? timeline : responsibility)(work), ...(notice && { emptyText: notice }) });
    say(work.length ? notice : "");
  }

  function gather() {
    ready = true;
    clearTimeout(timer);
    timer = setTimeout(() => { if (rootEl.checkVisibility()) draw(); }, GATHER);
  }

  return {
    render,
    async load() {
      const id = ++loadId;
      if (!ready) notice = "Loading the remaining records…";
      const sources = [
        ["work orders", async () => { orders = await rowsIf(sees("armory.view"), () => rpc("armory_orders")); }],
        ["cases", async () => { if (sees("watchtower.refer") || can("bridewell.view")) await ensure("watchtower", "main"); }],
        ["missions and Most Wanted", async () => { if (can("bridewell.view")) await ensure("bridewell"); }],
        ["agreements", () => affairs.load()],
        ["internal cases", async () => { if (CASE_READERS.some(sees)) await ensure("command", "cases"); }]
      ];
      const results = await Promise.allSettled(sources.map(([, read]) => read().then(() => { if (id === loadId) gather(); })));
      if (id !== loadId) return;
      const failed = results.filter(({ status }) => status === "rejected");
      failed.forEach(({ reason }) => console.error(reason));
      if (failed.length === sources.length) throw failed[0].reason;
      notice = failed.length ? `Could not load ${formatList(sources.filter((_, index) => results[index].status === "rejected").map(([name]) => name))}. Refresh the page to try again.` : "";
      gather();
    },
    reset() {
      loadId += 1;
      clearTimeout(timer);
      notice = "";
      orders = [];
      ready = false;
      projection.reset();
    }
  };
}
