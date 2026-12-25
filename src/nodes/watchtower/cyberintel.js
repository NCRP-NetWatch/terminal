import { button, blockHeading, cell, compose, dataTable, element, fillDatalist, kickerOf, linkButton, part, readout, statusCell, tag, tagList, timeTag, toned, writeTo } from "../../ui/dom.js";
import { markTag } from "../../ui/classification.js";
import { setOptions } from "../../ui/fields.js";
import { renderBlock, timeline } from "../../ui/dialog.js";
import { documentBlock, documentPage, prose } from "../../ui/markdown.js";
import { dossier, fact, filePhoto, fileTabs } from "../../ui/dossier.js";
import { createSortHead, keepRecord, placeChanged } from "../../ui/navigation.js";
import { caseNode, groupNode, placeNode, projected, targetNode } from "../../ui/projected.js";
import { createProjection, projectionSwitch } from "../../ui/projection.js";
import { rail } from "../../ui/rails.js";
import { describe } from "../../ui/tips.js";
import { excerpt } from "../../rules/markdown.js";
import { getRelativeLabel, getWorldDateLabel, getWorldDateTimeLabel, getWorldStampPresentation, olderThan } from "../../rules/dates.js";
import { codedTitle, compareText, formatCount, formatList, noneShown, plural, recordCode, textMatcher, toOptions } from "../../rules/format.js";
import { CASE_STATUS } from "../../rules/cases.js";
import { NOTE_KINDS, needsAgreement, revisionOf } from "../../rules/watchtower.js";
import { groupCode, groupFor, groupSearchFields, prepareGroups } from "../../rules/groups.js";
import { EVENT_KINDS, RECENT_DAYS, affiliationLink, aliasesOf, associatesOf, createReviewLog, developmentsOf, eventFields, involvementLink, isOpen, lately, ofInterest, pastAffiliations, stampOf, stanceLink, unfiledAffiliations } from "../../rules/intel.js";
import { statusTags, targetForms, traceLog } from "./case-file.js";
import { affiliationTag, createGroupForms, groupEmblem, groupTag, threatsOf } from "./groups.js";

const LOADING = "Loading cyberintelligence…";
const FEED_STEP = 12;
const PEOPLE_STEP = 15;
const LEAD = "LEADER";
const PERSON_COLUMNS = ["Individual", "Affiliation", "Status", "Cases", "Last trace"];
const MEMBER_COLUMNS = ["Name", "Role", "Status", "Cases", "Traces", "Last trace"];
const viewKey = ({ type, id }) => `${type}:${id ?? ""}`;
const recent = (value) => olderThan(value, RECENT_DAYS) ? getWorldDateLabel(value) : getRelativeLabel(value);

export function createCyberintel({ rootEl, dialog, files, images, can, clearance, text, getAccess, getStatuses, getCodes, findTarget, findTargetById, fileContext, wantedOf, updateTargets, addTargetNote, write, getCases, openCase, openRecord, personnel, groupBlocks, targetActions, recordTrace }) {
  const searchEl = part(rootEl, "search");
  const kindEl = part(rootEl, "view");
  const addEl = part(rootEl, "add");
  const bodyEl = part(rootEl, "body");
  const say = writeTo(part(rootEl, "status"));
  const review = createReviewLog(getAccess);
  const canEdit = () => can("watchtower.investigate");
  const canOpen = () => can("watchtower.file");
  let groups = [];
  let records = [];
  let board;
  let notice = LOADING;
  const views = new Map();
  let current = { type: "directory" };
  const field = createProjection({ label: "Organizations and open cases", emptyText: "No organizations to project." });
  const fieldSwitch = projectionSwitch("organizations", () => render());
  addEl.before(fieldSwitch.el);

  const forms = createGroupForms({
    kicker: kickerOf(rootEl), dialog, text, getCodes, write, say: (message) => (files.active ? files.say : say)(message), findTarget, updateTargets, addTargetNote,
    getGroups: () => groups,
    onSaved: (id) => { if (!files.active && current.type !== "group") openView({ type: "group", id }); }
  });
  const byId = (id) => groups.find((group) => group.id === id);
  const label = (category, code) => getCodes().of(category, code).label;

  function overview() {
    if (board) return board;
    const cases = getCases();
    const events = developmentsOf({ groups, records, cases });
    const casesOf = (test) => cases.filter((item) => item.subjects.some(test));
    const activity = new Map(groups.map((group) => [group.id, events.filter((event) => event.groups.includes(group))]));
    const involved = new Map(groups.map((group) => {
      const members = new Set(group.members.map(({ record }) => record.id));
      return [group.id, casesOf((subject) => subject.group_id === group.id || members.has(subject.target_id))];
    }));
    board = { events, activity, involved, casesOf };
    return board;
  }

  const subjectOf = ({ type, id }) => ({ group: byId, person: findTargetById })[type]?.(id);
  const titleOf = (view) => subjectOf(view)?.name ?? "Removed";

  function viewOf(type, id) {
    const key = viewKey({ type, id });
    if (!views.has(key)) views.set(key, reviewed({ type, id }));
    return views.get(key);
  }

  function reviewed(view) {
    if (view.type !== "group") return view;
    view.since = review.since(view.id);
    review.mark(view.id);
    return view;
  }

  function openView({ type, id }) {
    if (!files.active && rootEl.checkVisibility()) {
      reviewed(viewOf(type, id));
      return openRecord(viewKey({ type, id }), "watchtower", "groups");
    }
    const view = reviewed({ type, id });
    const draw = () => { const subject = subjectOf(view); return subject && PAGES[type](view, subject); };
    files.open({ key: viewKey(view), title: () => titleOf(view), kicker: type === "group" ? "WATCHTOWER // ORGANIZATION FILE" : "WATCHTOWER // TARGET FILE", clearance: clearance("watchtower.view"), draw });
  }

  function select(key) {
    const [type, id] = key?.split(":") ?? [];
    say("");
    current = type === "group" || (type === "person" && canOpen()) ? viewOf(type, Number(id)) : viewOf("directory");
  }

  keepRecord(rootEl, {
    record: () => current.type === "directory" ? null : { key: viewKey(current), label: subjectOf(current)?.name ?? "" },
    select,
    focus: () => { const headEl = bodyEl.querySelector("h3"); if (headEl) Object.assign(headEl, { tabIndex: -1 }).focus({ preventScroll: true }); }
  });
  const openGroup = (group) => openView({ type: "group", id: group.id });
  const openPerson = (record) => canOpen() && openView({ type: "person", id: record.id });

  const personLink = (record) => canOpen() ? linkButton(record.name, `Open target file for ${record.name}`, () => openPerson(record)) : element("span", "", record.name);
  const orgTag = (group) => groupTag(group, group.name, () => openGroup(group));
  const affiliationOf = (name) => affiliationTag(name, groupFor(groups, name), openGroup);
  const caseLink = (item) => describe(linkButton(item.code, `Open ${item.code}: ${item.title}`, () => openCase(item.id)), item.title);
  const caseLinks = (items) => items.length ? compose("span", "link-row", ...items.map(caseLink)) : element("span", "data-label", "—");
  const readable = (record) => overview().casesOf((subject) => subject.target_id === record.id);
  const face = (record) => images.frame(images.portraitOf("target", record.id), { size: "icon", open: false, caption: false });
  const subjectLink = (subject) => {
    const record = subject.target_id && findTargetById(subject.target_id);
    const group = subject.group_id && byId(subject.group_id);
    return record ? personLink(record) : group ? orgTag(group) : element("span", "", subject.name);
  };
  const threatTags = (group) => threatsOf(group, getCodes()).filter(({ assessed }) => assessed).map(({ scope, label: level, tone }) => ({ label: `${scope}: ${level}`, tone }));
  const heading = (title, action, allowed = canEdit()) => blockHeading(title, allowed && action);
  const none = (message) => element("p", "form-note", message);
  const more = (left, step, onClick) => left > 0 && button(`Show ${Math.min(left, step)} more`, onClick, "show-more");

  function redraw(node, draw) {
    node.replaceChildren(...draw().filter(Boolean));
    return node;
  }

  function development(event, { view, since }) {
    const fresh = review.isNew(event, since);
    const stamp = getWorldStampPresentation(event.at);
    const own = view.type === "group" ? byId(view.id) : null;
    const people = event.kind === "case" && !event.subject ? [] : event.records.filter((record) => view.type !== "person" || record.id !== view.id);
    const links = [
      ...(event.item ? [caseLink(event.item)] : []),
      ...people.map(personLink),
      ...(event.kind === "case" ? [] : event.groups.filter((group) => group !== own).map(orgTag))
    ];
    const body = event.item && !event.written ? event.item.title : event.text;
    const item = toned(compose("li", "development",
      compose("div", "note-head",
        compose("span", "", fresh && element("b", "new-mark", "New"), element("strong", "note-title", event.title)),
        describe(timeTag(recent(event.at), stamp?.iso ?? event.at, "note-date"), stamp?.label)),
      links.length > 0 && compose("div", "link-row", ...links),
      body && (view.type === "directory" ? element("p", "note-text", excerpt(body, 200)) : prose(body, "note-text")),
      markTag(event.classification),
      element("span", "note-meta", [event.author, event.meta].filter(Boolean).join(" · "))
    ), event.tone);
    item.dataset.kind = event.kind;
    return item;
  }

  function feed(view, events, { since, emptyText, action }) {
    const state = view.feed ??= { kind: "", limit: FEED_STEP };
    const node = element("div", "stack");
    const tests = { "": (event) => !event.minor, ...Object.fromEntries(EVENT_KINDS.map(({ value }) => [value, (event) => event.kind === value])) };
    const draw = () => redraw(node, () => {
      const kinds = [{ value: "", label: "Key changes" }, ...EVENT_KINDS].map((kind) => ({ ...kind, count: events.filter(tests[kind.value]).length })).filter(({ value, count }) => !value || count);
      if (!kinds.some(({ value }) => value === state.kind)) state.kind = "";
      const shown = events.filter(tests[state.kind]);
      const chips = kinds.map(({ value, label: name, count }) => {
        const chip = tag({ label: `${name} (${formatCount(count)})`, onClick: () => { Object.assign(state, { kind: value, limit: FEED_STEP }); draw(); [...node.querySelectorAll(".chip-row > button")].find((other) => other.dataset.value === value)?.focus(); } });
        chip.setAttribute("aria-pressed", String(value === state.kind));
        chip.dataset.value = value;
        return chip;
      });
      return [
        (kinds.length > 2 || action) && compose("div", "stat-row", compose("div", "chip-row", ...(kinds.length > 2 ? chips : [])), action && button(...action)),
        shown.length ? compose("ol", "notes-list", ...shown.slice(0, state.limit).map((event) => development(event, { view, since }))) : none(emptyText),
        more(shown.length - state.limit, FEED_STEP, () => { state.limit += FEED_STEP; draw(); })
      ];
    });
    return draw();
  }

  function orgRow(group) {
    const { activity, involved } = overview();
    const events = activity.get(group.id).filter((event) => !event.minor);
    const fresh = events.filter((event) => review.isNew(event)).length;
    const [latest] = events;
    const threats = threatTags(group);
    const name = linkButton(group.name, `Open the intelligence file for ${group.name}`, () => openGroup(group));
    name.classList.add("row-link");
    return compose("tr", "",
      cell(compose("div", "entity", groupEmblem(group), compose("div", "", name, element("small", "", [label("kind", group.kind), group.turf].filter(Boolean).join(" · "))))),
      cell(threats.length ? tagList(threats) : element("span", "data-label", "Not assessed")),
      compose("td", "", ...(group.figures.length ? [compose("span", "link-row", ...group.figures.slice(0, 3).map(({ record }) => personLink(record)), group.figures.length > 3 && element("span", "data-label", `+${group.figures.length - 3}`))] : []), element("small", "", group.members.length ? `${plural(group.members.length, "individual")} on file` : "No individuals on file")),
      cell(caseLinks(involved.get(group.id).filter(isOpen))),
      latest ? compose("td", "latest-trace", compose("b", "", fresh > 0 && element("span", "new-mark", `${formatCount(fresh)} new`), [recent(latest.at), latest.item?.code, latest.title].filter(Boolean).join(" · ")), element("span", "", excerpt([latest.kind !== "intel" && !latest.item && latest.records[0]?.name, latest.item && !latest.written ? latest.item.title : latest.text].filter(Boolean).join(". ") || "—", 110))) : cell("Nothing recorded", "data-label")
    );
  }

  function personRow(record) {
    return toned(compose("tr", "",
      cell(compose("div", "entity", face(record), compose("div", "", personLink(record), element("small", "", [record.wanted && `Most Wanted · ${wantedOf(record).label}`, record.role && record.roleLabel].filter(Boolean).join(" · "))))),
      cell(affiliationOf(record.affiliation)),
      statusCell(record.status, getStatuses().toneOf(record.status)),
      cell(caseLinks(readable(record).filter(isOpen))),
      cell(getWorldDateLabel(record.lastTrace?.addedAt, "—"))
    ), record.wanted && "danger");
  }

  const table = (columns, rows, name, emptyText) => dataTable(columns, rows, { name, className: "intel-table", emptyText });

  function peopleList(view, rows, title, emptyText) {
    const node = element("section", "stack");
    view.people ??= PEOPLE_STEP;
    const draw = () => redraw(node, () => [
      blockHeading(`${title} (${formatCount(rows.length)})`),
      rows.length ? table(PERSON_COLUMNS, rows.slice(0, view.people).map(personRow), title, "") : none(emptyText),
      more(rows.length - view.people, PEOPLE_STEP, () => { view.people += PEOPLE_STEP; draw(); })
    ]);
    return draw();
  }

  const lastActive = (group) => stampOf(overview().activity.get(group.id).find((event) => !event.minor)?.at);
  const orgHeadEl = element("tr");
  const orgHead = createSortHead(orgHeadEl, [
    { key: "name", label: "Organization", sort: (a, b) => compareText(a.name, b.name) },
    { key: "threat", label: "Threat", sort: (a, b) => threatRank(b) - threatRank(a) },
    { key: "members", label: "Individuals", sort: (a, b) => b.members.length - a.members.length },
    { key: "cases", label: "Cases" },
    { key: "activity", label: "Latest development", sort: (a, b) => lastActive(b) - lastActive(a) }
  ], () => render(), "activity");

  const lastSeen = (record) => stampOf(record.lastTrace?.addedAt);
  const threatRank = (group) => { const [street, net] = threatsOf(group, getCodes()).map(({ order }) => order); return Math.max(street, net) * 10 + Math.min(street, net); };

  const personNode = (record, extra) => targetNode(record, { images, tone: getStatuses().toneOf(record.status), open: canOpen() ? () => openPerson(record) : undefined, ...extra });
  const orgNode = (group, extra) => groupNode(group, { open: () => openGroup(group), ...extra });
  const workNode = (item, extra) => caseNode(item, { open: () => openCase(item.id), ...extra });
  const relationLinks = (list) => {
    const drawn = new Set();
    return list.flatMap((group) => group.relations.filter(({ group: other }) => list.includes(other) && !drawn.has([group.id, other.id].sort().join())).map(({ group: other, stance }) => {
      drawn.add([group.id, other.id].sort().join());
      return { from: `group-${group.id}`, to: `group-${other.id}`, kind: stanceLink(stance), words: Array(2).fill(label("stance", stance)) };
    }));
  };
  const namedIn = (subject) => ({ kind: involvementLink(subject.involvement), words: [`${subject.involvementOf.label} in`, `Names · ${subject.involvementOf.label}`] });

  function fieldOf(orgs) {
    const { involved } = overview();
    const items = [...new Set(orgs.flatMap((group) => involved.get(group.id).filter(isOpen)))];
    return {
      layout: "ring",
      rim: orgs.toSorted((a, b) => compareText(a.name, b.name)).map((group) => orgNode(group, { size: "lead", detail: label("kind", group.kind) })),
      inner: items.map((item) => workNode(item, { detail: item.code })),
      links: [...relationLinks(orgs), ...orgs.flatMap((group) => involved.get(group.id).filter(isOpen).map((item) => {
        const subject = item.subjects.find((entry) => entry.group_id === group.id);
        return { from: `group-${group.id}`, to: `case-${item.id}`, ...(subject ? namedIn(subject) : { kind: "cites", words: ["Its members are named in", "Names members of"] }) };
      }))],
      names: { associate: "Named, or at truce", cites: "Names a member", suspected: "Unverified" },
      note: "Open cases sit inside the ring, near the organizations they name."
    };
  }

  function groupModel(group) {
    const focus = orgNode(group, { size: "core", open: undefined });
    const items = overview().involved.get(group.id).toSorted((a, b) => isOpen(b) - isOpen(a));
    const casesOf = (record) => items.filter((item) => item.subjects.some((subject) => subject.target_id === record.id));
    const members = group.members.filter(({ record }) => !record.role).toSorted((a, b) => casesOf(b.record).length - casesOf(a.record).length || Boolean(b.record.wanted) - Boolean(a.record.wanted) || lastSeen(b.record) - lastSeen(a.record));
    const memberLink = ({ record, unverified, roleLabel }) => ({ from: focus.id, to: `target-${record.id}`, kind: unverified ? "suspected" : "associate", words: [record.role ? "Key figures" : unverified ? "Reported individuals" : "Individuals", unverified ? "Reported affiliation" : record.role ? roleLabel : "Affiliation"] });
    return {
      layout: "core", focus,
      sectors: [
        { id: "figures", label: "Key figures", nodes: group.figures.map(({ record, roleLabel }) => personNode(record, { size: "lead", detail: roleLabel })) },
        { id: "relations", label: "Relations", nodes: group.relations.map(({ group: other, stance }) => orgNode(other, { detail: label("stance", stance) })) },
        { id: "cases", label: "Investigations", nodes: items.map((item) => workNode(item)) },
        { id: "locations", label: "Locations", nodes: group.locations.map((place) => placeNode(place, label("location", place.type))) },
        { id: "members", label: "Individuals", nodes: members.map(({ record }) => personNode(record)) }
      ],
      links: [
        ...group.members.map(memberLink),
        ...group.relations.map(({ group: other, stance }) => ({ from: focus.id, to: `group-${other.id}`, kind: stanceLink(stance), words: Array(2).fill(label("stance", stance)) })),
        ...group.locations.map((place) => ({ from: focus.id, to: `place-${place.place}`, kind: "assigned", words: ["Locations", "Used by"] })),
        ...items.flatMap((item) => item.subjects.flatMap((subject) => subject.group_id === group.id ? [{ from: focus.id, to: `case-${item.id}`, ...namedIn(subject) }] : group.members.some(({ record }) => record.id === subject.target_id) ? [{ from: `target-${subject.target_id}`, to: `case-${item.id}`, ...namedIn(subject) }] : []))
      ],
      names: { associate: "On record", suspected: "Unverified", assigned: "Location" }
    };
  }

  function personModel(record) {
    const cases = overview().casesOf((subject) => subject.target_id === record.id);
    const group = groupFor(groups, record.affiliation);
    const focus = personNode(record, { size: "core", open: undefined });
    const past = pastAffiliations(record).map((name) => groupFor(groups, name)).filter((other) => other && other !== group);
    const associates = associatesOf(record, cases).map((entry) => ({ ...entry, record: findTargetById(entry.id) })).filter((entry) => entry.record);
    const named = [...new Set(cases.flatMap((item) => item.subjects.map((subject) => subject.group_id && byId(subject.group_id))))].filter((other) => other && other !== group && !past.includes(other));
    return {
      layout: "core", focus,
      sectors: [
        { id: "cases", label: "Investigations", nodes: cases.toSorted((a, b) => isOpen(b) - isOpen(a)).map((item) => workNode(item)) },
        { id: "affiliation", label: "Affiliation", nodes: [...(group ? [orgNode(group, { size: "lead", detail: record.roleLabel || label("role", "MEMBER") })] : []), ...[...new Set(past)].map((other) => orgNode(other, { detail: "Earlier or reported" }))] },
        { id: "associates", label: "Named together", nodes: associates.map(({ record: other, cases: shared }) => personNode(other, { detail: formatList(shared.map(({ code }) => code)) })) },
        { id: "named", label: "Organizations in the cases", nodes: named.map((other) => orgNode(other)) }
      ],
      links: [
        ...cases.flatMap((item) => item.subjects.flatMap((subject) => {
          const from = subject.target_id === record.id ? focus.id : subject.target_id ? `target-${subject.target_id}` : `group-${subject.group_id}`;
          return [{ from, to: `case-${item.id}`, ...namedIn(subject) }];
        })),
        ...(group ? [{ from: focus.id, to: `group-${group.id}`, kind: affiliationLink(record.affiliation), words: ["Affiliation", "Individuals"] }] : []),
        ...past.map((other) => ({ from: focus.id, to: `group-${other.id}`, kind: "former", words: ["Earlier or reported", "Earlier or reported"] })),
        ...associates.map(({ record: other }) => ({ from: focus.id, to: `target-${other.id}`, kind: "shared", words: ["Named together with", "Named together with"] }))
      ],
      names: { associate: "On record", suspected: "Unverified", former: "Earlier or reported" }
    };
  }

  const connections = (view, name, modelOf) => ({ id: "connections", label: "Connections", draw() {
    const model = modelOf();
    return [model.links.length ? projected(view, { label: `Connections of ${name}` }, model) : none("No connections recorded.")];
  } });

  function renderDirectory(view) {
    const { events } = overview();
    const query = searchEl.value.trim();
    const matches = textMatcher(query);
    const orgs = groups.filter((group) => (!kindEl.value || group.kind === kindEl.value) && matches(groupSearchFields(group, getCodes()))).sort((a, b) => orgHead.compare(a, b) || compareText(a.name, b.name));
    const people = records.filter((record) => query ? matches([record.name, record.affiliation, record.roleLabel, record.status, ...aliasesOf(record)]) : ofInterest(record)).sort((a, b) => Boolean(b.wanted) - Boolean(a.wanted) || lastSeen(b) - lastSeen(a));
    const unfiled = unfiledAffiliations(records, groups).filter(({ name }) => matches([name]));
    const scope = lately(events).filter((event) => query ? matches(eventFields(event)) : event.groups.length || event.item || event.records.some(ofInterest));
    const fresh = scope.filter((event) => !event.minor && review.isNew(event)).length;
    const since = review.since("") === review.reviewed() && review.reviewed();
    const intel = feed(view, scope, { emptyText: query ? `No developments match in the last ${RECENT_DAYS} days.` : `No developments in the last ${RECENT_DAYS} days.` });
    if (fieldSwitch.on) field.draw(fieldOf(orgs));
    const markAll = button("Mark read", () => { review.mark(); render(); });
    return [compose("div", "intel-board",
      rail({ key: "developments", label: "developments" }, "panel stack",
        heading("DEVELOPMENTS"),
        !query && compose("div", "stat-row", element("span", "form-note", `${fresh ? `${formatCount(fresh)} new` : "Nothing new"} ${since ? `since ${getWorldDateTimeLabel(new Date(since).toISOString())}` : `in the last ${RECENT_DAYS} days`}`), fresh > 0 && markAll),
        intel),
      compose("div", "stack",
        compose("section", "stack", blockHeading(`ORGANIZATIONS (${formatCount(orgs.length)})`), fieldSwitch.on ? field.el : table(orgHeadEl, orgs.map(orgRow), "Organizations on file", noneShown("organizations", groups.length, notice))),
        peopleList(view, people, query ? "INDIVIDUALS" : "PERSONS OF INTEREST", query ? "No individuals match." : "No key figures, wanted individuals, or case subjects on file."),
        unfiled.length > 0 && compose("section", "stack", blockHeading("AFFILIATIONS WITHOUT A FILE"), none("Reported on target files, but no organization here uses the name."), compose("div", "tag-list", ...unfiled.map(({ name, count }) => tag({ label: `${name} (${formatCount(count)})`, ariaLabel: `Show individuals affiliated with ${name}`, onClick: () => { searchEl.value = name; view.people = undefined; render(); scrollTo({ top: 0, behavior: "instant" }); } }))), query && canEdit() && compose("div", "button-row", ...unfiled.slice(0, 3).map(({ name }) => button(`Open a file for ${name}`, () => forms.edit(null, { name })))))
      )
    )];
  }

  function caseBrief(view, item, index, subject) {
    const opened = view.cases ??= new Map();
    const situation = item.situation ?? item.conclusion;
    const others = item.subjects.filter((other) => other !== subject && !(view.type === "group" && other.group_id === view.id));
    const node = toned(compose("details", "case-brief",
      compose("summary", "", element("b", "", item.code), element("strong", "", item.title), tag({ label: item.statusOf.label, tone: item.statusOf.tone }), element("small", "data-label", [subject?.involvementOf.label, item.lead_name ? `Lead: ${item.lead_name}` : "Unassigned"].filter(Boolean).join(" · "))),
      situation ? compose("div", "", element("span", "data-label", `${situation === item.conclusion ? "Conclusion" : "Current situation"} · ${recent(situation.addedAt)}`), element("p", "note-text", excerpt(situation.text, 420)), element("span", "note-meta", situation.author)) : element("p", "note-text", excerpt(item.summary, 300)),
      others.length > 0 && compose("div", "", element("span", "data-label", "Also named"), compose("div", "link-row", ...others.map(subjectLink))),
      compose("div", "stat-row", element("span", "data-label", [plural(item.entries.length, "log entry", "log entries"), item.evidence.length && plural(item.evidence.length, "evidence item"), item.objectives.length && `${item.done}/${item.objectives.length} objectives`].filter(Boolean).join(" · ")), button("Open case", () => openCase(item.id)))
    ), item.statusOf.tone);
    node.open = opened.get(item.id) ?? (index === 0 && isOpen(item));
    node.addEventListener("toggle", () => opened.set(item.id, node.open));
    return node;
  }

  function openAddToCase(kind, record, items) {
    dialog.formIn("WATCHTOWER // CASES")(record.name, {
      submitLabel: "Add to case",
      fields: [
        { name: "case", label: "Case", type: "select", required: true, wide: true, options: toOptions(items, codedTitle) },
        { name: "involvement", label: "Involvement", type: "select", options: getCodes().list("involvement") }
      ],
      run: ({ case: id, involvement }) => write("case_subject", { p_case: Number(id), p_subject: null, p_kind: kind, p_name: record.name, p_involvement: involvement, p_remove: false })
    });
  }

  function addToCase(kind, record) {
    const items = getCases().filter((item) => item.can_log && item.status !== CASE_STATUS.CLOSED && !item.subjects.some((subject) => subject[`${kind}_id`] === record.id));
    return items.length > 0 && ["Add", () => openAddToCase(kind, record, items)];
  }

  const investigations = (view, items, subjectOf, ...actions) => [
    blockHeading(`INVESTIGATIONS (${formatCount(items.length)})`, ...actions),
    ...(items.length ? items.toSorted((a, b) => isOpen(b) - isOpen(a)).map((item, index) => caseBrief(view, item, index, subjectOf(item))) : [none("No case you can read names this file.")])
  ];

  const personLine = (record, detail) => toned(compose("div", "entity person-line", face(record), compose("div", "", personLink(record), detail && element("small", "", detail)), tag({ label: record.status, tone: getStatuses().toneOf(record.status) })), record.wanted && "danger");

  function memberRow({ record, roleLabel, unverified, lastTrace }) {
    const tone = getStatuses().toneOf(record.status);
    return toned(compose("tr", "", cell(personLink(record)), compose("td", "", roleLabel, unverified && element("small", "", "Unverified")), statusCell(record.status, tone), cell(caseLinks(readable(record).filter(isOpen))), cell(formatCount(record.traces)), cell(getWorldDateLabel(lastTrace ?? record.lastTrace?.addedAt, "—"))), tone);
  }

  function renderGroup(view, group) {
    const { activity, involved } = overview();
    const events = lately(activity.get(group.id));
    const history = group.notes;
    const threats = threatsOf(group, getCodes()).map(({ scope, label: level, tone }) => ({ label: `${scope} threat: ${level}`, tone }));
    const recordMember = ["Record members", () => forms.members(group)];
    return dossier({
      visual: groupEmblem(group),
      code: `${groupCode(group.id)} // ${label("kind", group.kind)}`,
      name: group.name,
      tags: threats,
      note: group.aliases.length > 0 && none(`Also filed as ${formatList(group.aliases)}.`),
      facts: [fact("Turf", group.turf || "Not recorded"), fact("Individuals on file", formatCount(group.members.length)), fact("Last traced", getWorldDateLabel(group.traced[0]?.note.addedAt, "—"))],
      actions: canEdit() ? [["Edit file", () => forms.edit(group)], ...(can("watchtower.control") ? [...(groups.length > 1 ? [["Merge duplicate", () => forms.merge(group)]] : []), ["Remove", () => forms.remove(group)]] : [])] : [],
      main: [
        documentBlock({ label: "ASSESSMENT", title: `${group.name} assessment`, text: group.overview, empty: "No assessment recorded. The file history below states what is on record.", stamp: revisionOf(group.notes), actions: [canEdit() && ["Edit assessment", () => forms.assess(group)]] }),
        fileTabs(view, [
          { id: "developments", label: "Developments", count: events.length, draw: () => [feed(view, events, { since: view.since, action: can("watchtower.note") && ["Log intel", () => forms.intel(group)], emptyText: `No intel, traces, or case activity in the last ${RECENT_DAYS} days.` })] },
          connections(view, group.name, () => groupModel(group)),
          { id: "members", label: "Individuals", count: group.members.length, draw: () => [canEdit() && compose("div", "button-row", button(...recordMember)), table(MEMBER_COLUMNS, group.members.map(memberRow), `${group.name} individuals on file`, "No target files name this organization.")] },
          { id: "history", label: "File history", count: history.length, draw: () => [timeline(history.toReversed(), "No changes recorded.")] }
        ])
      ],
      side: [
        ...investigations(view, involved.get(group.id), () => null, addToCase("group", group)),
        heading(`KEY FIGURES (${formatCount(group.figures.length)})`, ["Add", () => forms.members(group, LEAD)]),
        ...(group.figures.length ? group.figures.map(({ record, roleLabel }) => personLine(record, [roleLabel, plural(record.traces, "trace")].join(" · "))) : [none("No leader, lieutenant, or netrunner identified.")]),
        heading("RELATIONS", ["Record", () => forms.relations(group)]),
        group.relations.length ? readout(group.relations.map(({ group: other, stance }) => { const { label: term, tone } = getCodes().of("stance", stance); return { term, tone, description: orgTag(other) }; })) : none("No relations recorded."),
        heading("LOCATIONS", ["Add", () => forms.locations(group)]),
        group.locations.length ? readout(group.locations.map((place) => ({ term: label("location", place.type), description: compose("span", "", canEdit() ? linkButton(place.place, `Update or clear ${place.place}`, () => forms.location(group, place)) : place.place, place.district && element("small", "", place.district)) }))) : none("No locations recorded."),
        ...groupBlocks(group)
      ]
    });
  }

  function fieldNotes(record, add) {
    const written = record.notes.filter(({ kind }) => kind === NOTE_KINDS.NOTE).toReversed();
    const page = written.length ? compose("article", "document-page note-page", ...written.map((entry) => compose("section", "", element("p", "data-label", [entry.provenance.reliability?.label, getWorldStampPresentation(entry.addedAt)?.label, entry.author, ...entry.provenance.meta].filter(Boolean).join(" · ")), prose(entry.text, "document"), markTag(entry.classification)))) : documentPage("", `${record.name} assessment`, "No assessment recorded. The traces and cases below state what is on record.");
    page.setAttribute("aria-label", `${record.name} assessment`);
    return compose("section", "document-block", heading("ASSESSMENT", add, Boolean(add)), page);
  }

  function renderPerson(view, record) {
    const { events, casesOf } = overview();
    const context = fileContext(record);
    const offered = new Map(targetForms(record, context).map((form) => [form.id, form]));
    const operation = (id, title = offered.get(id)?.label) => offered.has(id) && [title, () => forms.run(record, offered.get(id))];
    const cases = casesOf((subject) => subject.target_id === record.id);
    const changes = lately(events).filter((event) => event.kind !== "trace" && event.title.split(" · ")[0] !== "Field note" && event.records.includes(record));
    const traces = record.notes.filter(({ kind }) => kind === NOTE_KINDS.TRACE || kind === NOTE_KINDS.SANCTION);
    const history = record.notes.filter(({ kind }) => kind === NOTE_KINDS.EDIT);
    const group = groupFor(groups, record.affiliation);
    const aliases = aliasesOf(record);
    const past = pastAffiliations(record);
    const associates = associatesOf(record, cases);
    const photos = images.of("target", record.id);
    const totals = context.charges.totals(record.notes.filter(({ kind }) => kind === NOTE_KINDS.SANCTION)).filter(({ meta }) => meta);
    const peers = group ? group.figures.filter((figure) => figure.record !== record) : [];
    return dossier({
      visual: filePhoto(images, record.id, record.name),
      code: `${recordCode("TGT", record.id)} // ${[group?.name ?? record.affiliation ?? "Individual", record.role && record.roleLabel].filter(Boolean).join(" // ")}`,
      name: record.name,
      tags: statusTags(record, context),
      note: compose("div", "", toned(element("p", "engagement", getStatuses().get(record.status)?.description), getStatuses().toneOf(record.status)), needsAgreement(getStatuses().get(record.status), record.affiliation) && !record.agreement_id && toned(element("p", "engagement", "No protective agreement in force. SUCCUBUS status requires one. Link the agreement or change the status (SOP D.4.4)."), "warning"), aliases.length > 0 && none(`Previously filed as ${formatList(aliases)}.`)),
      facts: [fact("Affiliation", affiliationOf(record.affiliation)), ...(group ? [fact("Position", record.roleLabel || label("role", "MEMBER"))] : []), fact("Times traced", formatCount(record.traces)), fact("First trace", getWorldDateLabel(record.traceNotes[0]?.addedAt, "—")), fact("Last trace", getWorldDateLabel(record.lastTrace?.addedAt, "—"))],
      actions: [can("watchtower.record") && ["Record trace", () => recordTrace(record)], ...targetActions(record), operation("sanction", "Record sanction"), operation("record"), operation("merge", "Merge duplicate"), personnel.canOpen(record.personnel) && ["Open personnel file", () => void personnel.open(record.personnel)]].filter(Boolean),
      main: [
        fieldNotes(record, operation("note")),
        fileTabs(view, [
          { id: "developments", label: "Developments", count: changes.length, draw: () => [feed(view, changes, { emptyText: `No status, affiliation, or case changes in the last ${RECENT_DAYS} days.` })] },
          connections(view, record.name, () => personModel(record)),
          { id: "traces", label: "Traces and sanctions", count: traces.length, draw: () => [timeline(traceLog(traces, context.charges).reverse(), "No traces recorded.")] },
          { id: "history", label: "File history", count: history.length, draw: () => [timeline(traceLog(history, context.charges).reverse(), "No changes recorded.")] }
        ])
      ],
      side: [
        ...investigations(view, cases, (item) => item.subjects.find((subject) => subject.target_id === record.id), operation("refer"), !record.serving && addToCase("target", record)),
        heading("RELATIONSHIPS"),
        ...associates.flatMap(({ id, cases: shared }) => { const other = findTargetById(id); return other ? [personLine(other, `Named together in ${formatList(shared.map(({ code }) => code))}`)] : []; }),
        ...peers.filter(({ record: other }) => !associates.some(({ id }) => id === other.id)).map(({ record: other, roleLabel }) => personLine(other, `${roleLabel}, ${group.name}`)),
        !associates.length && !peers.length && none("No associates on record."),
        past.length > 0 && readout([fact("Earlier or reported", compose("span", "link-row", ...past.map((name) => affiliationOf(name))))]),
        ...(totals.length ? [heading("SANCTION TOTALS"), readout(totals.map(({ label: term, value, meta }) => fact(term, compose("span", "", value, element("small", "", meta)))))] : []),
        ...(photos.length || operation("image") ? [heading("IMAGES", operation("image", "Add"), Boolean(operation("image"))), images.gallery(photos, { label: record.name, onRemove: context.actions.onRemoveImage })] : []),
        ...context.extraBlocks.map((block) => renderBlock(block))
      ]
    });
  }

  const PAGES = { directory: renderDirectory, group: renderGroup, person: renderPerson };

  function render() {
    const subject = subjectOf(current);
    if (current.type !== "directory" && !subject) {
      if (notice) return void bodyEl.replaceChildren(none(notice));
      select(null);
      return render();
    }
    const listing = current.type === "directory";
    part(rootEl, "intro").textContent = text(canEdit() ? "watchtower.groups.manage" : "watchtower.groups");
    addEl.hidden = !canEdit() || !listing;
    kindEl.parentElement.hidden = !listing;
    fieldSwitch.el.hidden = !listing;
    bodyEl.className = listing ? "" : "dossier";
    bodyEl.replaceChildren(...PAGES[current.type](current, subject));
    placeChanged();
  }

  function browse() {
    select(null);
    delete current.people;
    render();
  }

  for (const control of [searchEl, kindEl]) control.addEventListener("input", browse);
  addEl.addEventListener("click", () => forms.edit());

  return {
    render,
    refresh() {
      board = undefined;
      if (rootEl.checkVisibility()) render();
    },
    openGroup,
    openPerson,
    groupFor: (affiliation) => groupFor(groups, affiliation),
    byId,
    all: () => groups,
    names: () => groups.map(({ name }) => name),
    setData(rows, targets) {
      groups = prepareGroups(rows, targets, getCodes());
      records = targets;
      board = undefined;
      setOptions(kindEl, [{ value: "", label: "All types" }, ...getCodes().list("kind", groups.map((group) => group.kind))]);
      fillDatalist(part(rootEl, "district-suggestions"), getCodes().list("district").map(({ label: name }) => name));
      notice = "";
    },
    reset() {
      groups = [];
      records = [];
      board = undefined;
      views.clear();
      current = viewOf("directory");
      notice = LOADING;
      searchEl.value = "";
      kindEl.value = "";
      orgHead.reset();
      say("");
      bodyEl.replaceChildren();
    }
  };
}
