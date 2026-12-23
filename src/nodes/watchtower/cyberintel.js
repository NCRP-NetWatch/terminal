import { button, blockHeading, cell, compose, element, fillDatalist, fillRows, kickerOf, linkButton, part, readout, sheetHead, statusCell, tableWrap, tag, tagList, timeTag, toned, writeTo } from "../../ui/dom.js";
import { renderNavButtons } from "../../ui/navigation.js";
import { setOptions } from "../../ui/fields.js";
import { notesList, renderBlock, timeline } from "../../ui/dialog.js";
import { documentBlock, documentPage, prose } from "../../ui/markdown.js";
import { describe } from "../../ui/tips.js";
import { excerpt } from "../../rules/markdown.js";
import { getRelativeLabel, getWorldDateLabel, getWorldDateTimeLabel, getWorldStampPresentation, olderThan } from "../../rules/dates.js";
import { compareText, formatCount, formatList, noneShown, plural, recordCode, sortByControl, textMatcher } from "../../rules/format.js";
import { NOTE_KINDS, isNetWatch, revisionOf } from "../../rules/watchtower.js";
import { NETWATCH, groupCode, groupFor, groupSearchFields, prepareGroups } from "../../rules/groups.js";
import { EVENT_KINDS, RECENT_DAYS, aliasesOf, associatesOf, createReviewLog, developmentsOf, eventFields, isOpen, lately, ofInterest, pastAffiliations, stampOf, unfiledAffiliations } from "../../rules/intel.js";
import { statusTags, targetForms, traceLog } from "./case-file.js";
import { createGroupForms, groupEmblem, groupTag, threatsOf } from "./groups.js";

const LOADING = "Loading cyberintelligence…";
const FEED_STEP = 12;
const PEOPLE_STEP = 15;
const LEAD = "LEADER";
const ORG_COLUMNS = ["Organization", "Threat", "Key figures", "Cases", "Latest development"];
const PERSON_COLUMNS = ["Individual", "Affiliation", "Status", "Cases", "Last trace"];
const MEMBER_COLUMNS = ["Name", "Role", "Status", "Cases", "Traces", "Last trace"];
const viewKey = ({ type, id }) => `${type}:${id ?? ""}`;
const recent = (value) => olderThan(value, RECENT_DAYS) ? getWorldDateLabel(value) : getRelativeLabel(value);

export function createCyberintel({ rootEl, dialog, images, can, text, getAccess, getStatuses, getCodes, findTarget, findTargetById, fileContext, wantedOf, updateTarget, addTargetNote, write, getCases, openCase, personnel, groupBlocks }) {
  const searchEl = part(rootEl, "search");
  const kindEl = part(rootEl, "view");
  const sortEl = part(rootEl, "sort");
  const addEl = part(rootEl, "add");
  const trailEl = part(rootEl, "trail");
  const bodyEl = part(rootEl, "body");
  const say = writeTo(part(rootEl, "status"));
  const review = createReviewLog(getAccess);
  const canEdit = () => can("watchtower.investigate");
  const canOpen = () => can("watchtower.file");
  const home = () => ({ type: "directory" });
  let groups = [];
  let records = [];
  let board;
  let notice = LOADING;
  let trail = [home()];
  const current = () => trail.at(-1);

  const forms = createGroupForms({
    kicker: kickerOf(rootEl), dialog, getCodes, write, say, findTarget, updateTarget, addTargetNote,
    getGroups: () => groups,
    onSaved: (id) => { if (current().type !== "group") go({ type: "group", id }); }
  });
  const groupOf = (record) => groupFor(groups, record.affiliation);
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

  const titleOf = ({ type, id, label: name }) => name ?? (type === "group" ? byId(id)?.name : type === "person" ? findTargetById(id)?.name : "Directory") ?? "Removed";

  function go(view) {
    const at = trail.findIndex((step) => viewKey(step) === viewKey(view));
    trail = at >= 0 ? trail.slice(0, at + 1) : [...trail, { ...view, scroll: 0 }];
    say("");
    if (view.type === "group") Object.assign(current(), { since: review.since(view.id) }) && review.mark(view.id);
    if (!rootEl.checkVisibility()) return;
    restore();
    if (current().type !== "directory") Object.assign(bodyEl.querySelector("h3"), { tabIndex: -1 }).focus({ preventScroll: true });
  }
  const openGroup = (group) => go({ type: "group", id: group.id });
  const openPerson = (record) => canOpen() && go({ type: "person", id: record.id });
  const showCase = (item) => openCase(item.id, { label: titleOf(current()) });

  const personLink = (record, name = record.name) => canOpen() ? linkButton(name, `Open intelligence profile for ${record.name}`, () => openPerson(record)) : element("span", "", name);
  const orgTag = (group) => groupTag(group, group.name, () => openGroup(group));
  const affiliationTag = (record) => {
    const group = groupOf(record);
    return group ? groupTag(group, record.affiliation, () => openGroup(group)) : isNetWatch(record.affiliation) ? groupTag(NETWATCH, record.affiliation) : element("span", "data-label", record.affiliation || "—");
  };
  const caseLink = (item) => describe(linkButton(item.code, `Open ${item.code}: ${item.title}`, () => showCase(item)), item.title);
  const caseLinks = (items) => items.length ? compose("span", "link-row", ...items.map(caseLink)) : element("span", "data-label", "—");
  const readable = (record) => overview().casesOf((subject) => subject.target_id === record.id);
  const face = (record, size = "icon") => images.frame(images.portraitOf("target", record.id), { size, open: false, caption: false });
  const subjectLink = (subject) => {
    const record = subject.target_id && findTargetById(subject.target_id);
    const group = subject.group_id && byId(subject.group_id);
    return record ? personLink(record) : group ? orgTag(group) : element("span", "", subject.name);
  };
  const threatTags = (group) => threatsOf(group, getCodes()).filter(({ assessed }) => assessed).map(({ scope, label: level, tone }) => ({ label: `${scope}: ${level}`, tone }));
  const heading = (title, action, allowed = canEdit()) => blockHeading(title, allowed && action);
  const none = (message) => element("p", "form-note", message);
  const more = (left, step, onClick) => left > 0 && button(`Show ${Math.min(left, step)} more`, onClick, "show-more");

  function redraw(view, node, draw) {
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
      ...people.map((record) => personLink(record)),
      ...(event.kind === "case" ? [] : event.groups.filter((group) => group !== own).map(orgTag))
    ];
    const body = event.item && !event.written ? event.item.title : event.text;
    const item = toned(compose("li", "development",
      compose("div", "note-head",
        compose("span", "", fresh && element("b", "new-mark", "New"), element("strong", "note-title", event.title)),
        describe(timeTag(recent(event.at), stamp?.iso ?? event.at, "note-date"), stamp?.label)),
      links.length > 0 && compose("div", "link-row", ...links),
      body && (view.type === "directory" ? element("p", "note-text", excerpt(body, 200)) : prose(body, "note-text")),
      element("span", "note-meta", [event.author, event.meta].filter(Boolean).join(" · "))
    ), event.tone);
    item.dataset.kind = event.kind;
    return item;
  }

  function feed(view, events, { since, emptyText, action }) {
    const state = view.feed ??= { kind: "", limit: FEED_STEP };
    const node = element("div", "stack");
    const tests = { "": (event) => !event.minor, ...Object.fromEntries(EVENT_KINDS.map(({ value }) => [value, (event) => event.kind === value])) };
    const draw = () => redraw(view, node, () => {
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
      cell(affiliationTag(record)),
      statusCell(record.status, getStatuses().toneOf(record.status)),
      cell(caseLinks(readable(record).filter(isOpen))),
      cell(getWorldDateLabel(record.lastTrace?.addedAt, "—"))
    ), record.wanted && "danger");
  }

  function table(columns, rows, name, emptyText) {
    const body = element("tbody");
    const wrap = tableWrap(columns, body);
    wrap.classList.add("intel-table");
    body.parentElement.setAttribute("aria-label", name);
    fillRows(body, rows, emptyText);
    return wrap;
  }

  function peopleList(view, rows, title, emptyText) {
    const node = element("section", "stack");
    view.people ??= PEOPLE_STEP;
    const draw = () => redraw(view, node, () => [
      blockHeading(`${title} (${formatCount(rows.length)})`),
      rows.length ? table(PERSON_COLUMNS, rows.slice(0, view.people).map(personRow), title, "") : none(emptyText),
      more(rows.length - view.people, PEOPLE_STEP, () => { view.people += PEOPLE_STEP; draw(); })
    ]);
    return draw();
  }

  const lastSeen = (record) => stampOf(record.lastTrace?.addedAt);
  const threatRank = (group) => { const [street, net] = threatsOf(group, getCodes()).map(({ order }) => order); return Math.max(street, net) * 10 + Math.min(street, net); };

  function renderDirectory(view) {
    const { events, activity } = overview();
    const query = searchEl.value.trim();
    const matches = textMatcher(query);
    const orgs = sortByControl(groups.filter((group) => (!kindEl.value || group.kind === kindEl.value) && matches(groupSearchFields(group, getCodes()))), sortEl.value, {
      numericFields: ["activity", "threat", "members"],
      valueOf: { activity: (group) => stampOf(activity.get(group.id).find((event) => !event.minor)?.at), threat: threatRank, members: (group) => group.members.length },
      tiebreak: (a, b) => compareText(a.name, b.name)
    });
    const people = records.filter((record) => query ? matches([record.name, record.affiliation, record.roleLabel, record.status, ...aliasesOf(record)]) : ofInterest(record)).sort((a, b) => Boolean(b.wanted) - Boolean(a.wanted) || lastSeen(b) - lastSeen(a));
    const unfiled = unfiledAffiliations(records, groups).filter(({ name }) => matches([name]));
    const scope = lately(events).filter((event) => query ? matches(eventFields(event)) : event.groups.length || event.item || event.records.some(ofInterest));
    const fresh = scope.filter((event) => !event.minor && review.isNew(event)).length;
    const since = review.since("") === review.reviewed() && review.reviewed();
    const intel = feed(view, scope, { emptyText: query ? `No developments match in the last ${RECENT_DAYS} days.` : `No developments in the last ${RECENT_DAYS} days.` });
    const markAll = button("Mark reviewed", () => { review.mark(); render(); });
    return [compose("div", "intel-board",
      compose("aside", "panel stack",
        heading("DEVELOPMENTS"),
        !query && compose("div", "stat-row", element("span", "form-note", `${fresh ? `${formatCount(fresh)} new` : "Nothing new"} ${since ? `since ${getWorldDateTimeLabel(new Date(since).toISOString())}` : `in the last ${RECENT_DAYS} days`}`), fresh > 0 && markAll),
        intel),
      compose("div", "stack",
        compose("section", "stack", blockHeading(`ORGANIZATIONS (${formatCount(orgs.length)})`), table(ORG_COLUMNS, orgs.map(orgRow), "Organizations on file", noneShown("organizations", groups.length, notice))),
        peopleList(view, people, query ? "INDIVIDUALS" : "PERSONS OF INTEREST", query ? "No individuals match." : "No key figures, wanted individuals or case subjects on file."),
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
      compose("div", "stat-row", element("span", "data-label", [plural(item.entries.length, "log entry", "log entries"), item.evidence.length && plural(item.evidence.length, "evidence item"), item.objectives.length && `${item.done}/${item.objectives.length} objectives`].filter(Boolean).join(" · ")), button("Open case", () => showCase(item)))
    ), item.statusOf.tone);
    node.open = opened.get(item.id) ?? (index === 0 && isOpen(item));
    node.addEventListener("toggle", () => opened.set(item.id, node.open));
    return node;
  }

  const investigations = (view, items, subjectOf, action) => [
    heading(`INVESTIGATIONS (${formatCount(items.length)})`, action, Boolean(action)),
    ...(items.length ? items.toSorted((a, b) => isOpen(b) - isOpen(a)).map((item, index) => caseBrief(view, item, index, subjectOf(item))) : [none("No case you can read names this file.")])
  ];

  const personLine = (record, detail) => toned(compose("div", "entity person-line", face(record), compose("div", "", personLink(record), detail && element("small", "", detail)), tag({ label: record.status, tone: getStatuses().toneOf(record.status) })), record.wanted && "danger");

  function tabs(view, items) {
    const nav = element("nav", "sub-nav");
    const panel = element("div", "stack");
    nav.setAttribute("aria-label", "File sections");
    const select = (id) => { view.tab = id; panel.replaceChildren(...items.find((item) => item.id === id).draw().filter(Boolean)); };
    if (!items.some(({ id }) => id === view.tab)) view.tab = undefined;
    const active = view.tab ?? (items.find(({ count }) => count) ?? items[0]).id;
    renderNavButtons(nav, items.map(({ id, label: name, count }) => ({ id, label: `${name} (${formatCount(count)})` })), { activeId: active, onSelect: select });
    select(active);
    return compose("section", "stack dossier-record", nav, panel);
  }

  function dossier({ visual, code, name, tags, note, facts, actions, main, side }) {
    return [
      compose("header", "panel dossier-head", visual,
        compose("div", "stack", sheetHead(code, name, tagList(tags)), note, compose("div", "stat-row", readout(facts, "readout fact-line"), actions.length > 0 && compose("div", "button-row", ...actions.map(([title, run]) => button(title, run)))))),
      compose("div", "dossier-body", compose("aside", "stack dossier-side", ...side), compose("div", "stack dossier-main", ...main))
    ];
  }

  const fact = (term, description) => ({ term, description });

  function memberRow({ record, roleLabel, unverified, lastTrace }) {
    const tone = getStatuses().toneOf(record.status);
    return toned(compose("tr", "", cell(personLink(record)), compose("td", "", roleLabel, unverified && element("small", "", "Unverified")), statusCell(record.status, tone), cell(caseLinks(readable(record).filter(isOpen))), cell(formatCount(record.traces)), cell(getWorldDateLabel(lastTrace ?? record.lastTrace?.addedAt, "—"))), tone);
  }

  function renderGroup(view, group) {
    const { activity, involved } = overview();
    const events = lately(activity.get(group.id));
    const history = group.notes;
    const threats = threatsOf(group, getCodes()).map(({ scope, label: level, tone }) => ({ label: `${scope} threat: ${level}`, tone }));
    const recordMember = ["Record member", () => forms.member(group)];
    return dossier({
      visual: groupEmblem(group),
      code: `${groupCode(group.id)} // ${label("kind", group.kind)}`,
      name: group.name,
      tags: threats,
      note: group.aliases.length > 0 && none(`Also filed as ${formatList(group.aliases)}.`),
      facts: [fact("Turf", group.turf || "Not recorded"), fact("Individuals on file", formatCount(group.members.length)), fact("Last traced", getWorldDateLabel(group.traced[0]?.note.addedAt, "—"))],
      actions: canEdit() ? [["Edit file", () => forms.edit(group)], ...(can("watchtower.control") ? [["Remove", () => forms.remove(group)]] : [])] : [],
      main: [
        documentBlock({ label: "ASSESSMENT", title: `${group.name} assessment`, text: group.overview, empty: "No assessment written. File history below shows what is on record.", stamp: revisionOf(group.notes), actions: [canEdit() && ["Edit assessment", () => forms.assess(group)]] }),
        tabs(view, [
          { id: "developments", label: "Developments", count: events.length, draw: () => [feed(view, events, { since: view.since, action: can("watchtower.note") && ["Log intel", () => forms.intel(group)], emptyText: `No intel, traces or case activity in the last ${RECENT_DAYS} days.` })] },
          { id: "members", label: "Individuals", count: group.members.length, draw: () => [canEdit() && compose("div", "button-row", button(...recordMember)), table(MEMBER_COLUMNS, group.members.map(memberRow), `${group.name} individuals on file`, "No target files name this organization.")] },
          { id: "history", label: "File history", count: history.length, draw: () => [timeline(history.toReversed(), "No changes recorded.")] }
        ])
      ],
      side: [
        ...investigations(view, involved.get(group.id), () => null),
        heading(`KEY FIGURES (${formatCount(group.figures.length)})`, ["Add", () => forms.member(group, LEAD)]),
        ...(group.figures.length ? group.figures.map(({ record, roleLabel }) => personLine(record, [roleLabel, plural(record.traces, "trace")].join(" · "))) : [none("No leader, lieutenant or netrunner identified.")]),
        heading("RELATIONS", ["Record", () => forms.relation(group)]),
        group.relations.length ? readout(group.relations.map(({ group: other, stance }) => { const { label: term, tone } = getCodes().of("stance", stance); return { term, tone, description: orgTag(other) }; })) : none("No relations recorded."),
        heading("LOCATIONS", ["Add", () => forms.location(group)]),
        group.locations.length ? readout(group.locations.map((place) => ({ term: label("location", place.type), description: compose("span", "", canEdit() ? linkButton(place.place, `Update or clear ${place.place}`, () => forms.location(group, place)) : place.place, place.district && element("small", "", place.district)) }))) : none("No locations recorded."),
        ...groupBlocks(group)
      ]
    });
  }

  function fieldNotes(record, add) {
    const written = record.notes.filter(({ kind }) => kind === NOTE_KINDS.NOTE).toReversed();
    const page = written.length ? compose("article", "document-page note-page", ...written.map((entry) => compose("section", "", element("p", "data-label", [entry.provenance.reliability?.label, getWorldStampPresentation(entry.addedAt)?.label, entry.author, ...entry.provenance.meta].filter(Boolean).join(" · ")), prose(entry.text, "document")))) : documentPage("", `${record.name} assessment`, "No assessment written. Traces and cases below show what is on record.");
    page.setAttribute("aria-label", `${record.name} assessment`);
    return compose("section", "document-block", heading("ASSESSMENT", add, Boolean(add)), page);
  }

  function renderPerson(view, record) {
    const { activity, events, casesOf } = overview();
    const context = fileContext(record);
    const offered = new Map(targetForms(record, context).map((form) => [form.id, form]));
    const operation = (id, title = offered.get(id)?.label) => offered.has(id) && [title, () => forms.run(record, offered.get(id))];
    const cases = casesOf((subject) => subject.target_id === record.id);
    const changes = lately(events).filter((event) => event.kind !== "trace" && event.title.split(" · ")[0] !== "Field note" && event.records.includes(record));
    const traces = record.notes.filter(({ kind }) => kind === NOTE_KINDS.TRACE || kind === NOTE_KINDS.SANCTION);
    const history = record.notes.filter(({ kind }) => kind === NOTE_KINDS.EDIT);
    const group = groupOf(record);
    const aliases = aliasesOf(record);
    const past = pastAffiliations(record);
    const associates = associatesOf(record, cases);
    const photos = images.of("target", record.id);
    const totals = context.charges.totals(record.notes.filter(({ kind }) => kind === NOTE_KINDS.SANCTION)).filter(({ meta }) => meta);
    const peers = group ? group.figures.filter((figure) => figure.record !== record) : [];
    return dossier({
      visual: images.frame(images.portraitOf("target", record.id), { size: "portrait", caption: false, label: `File photo of ${record.name}` }),
      code: `${recordCode("TGT", record.id)} // ${[group?.name ?? record.affiliation ?? "Individual", record.role && record.roleLabel].filter(Boolean).join(" // ")}`,
      name: record.name,
      tags: statusTags({ ...record, openCases: [] }, context),
      note: compose("div", "", toned(element("p", "engagement", getStatuses().get(record.status)?.description), getStatuses().toneOf(record.status)), aliases.length > 0 && none(`Previously filed as ${formatList(aliases)}.`)),
      facts: [fact("Affiliation", affiliationTag(record)), ...(group ? [fact("Position", record.roleLabel || label("role", "MEMBER"))] : []), fact("Times traced", formatCount(record.traces)), fact("First trace", getWorldDateLabel(record.traceNotes[0]?.addedAt, "—")), fact("Last trace", getWorldDateLabel(record.lastTrace?.addedAt, "—"))],
      actions: [operation("record"), operation("sanction", "Record sanction"), operation("merge", "Merge duplicate"), personnel.canOpen(record.personnel) && ["Open personnel file", () => void personnel.open(record.personnel)]].filter(Boolean),
      main: [
        fieldNotes(record, operation("note")),
        tabs(view, [
          { id: "developments", label: "Developments", count: changes.length, draw: () => [feed(view, changes, { emptyText: `No status, affiliation or case changes in the last ${RECENT_DAYS} days.` })] },
          { id: "traces", label: "Traces and sanctions", count: traces.length, draw: () => [timeline(traceLog(traces, context.charges).reverse(), "No traces recorded.")] },
          { id: "history", label: "File history", count: history.length, draw: () => [timeline(traceLog(history, context.charges).reverse(), "No changes recorded.")] }
        ])
      ],
      side: [
        ...investigations(view, cases, (item) => item.subjects.find((subject) => subject.target_id === record.id), operation("refer")),
        heading("RELATIONSHIPS"),
        ...associates.flatMap(({ id, cases: shared }) => { const other = findTargetById(id); return other ? [personLine(other, `Named together in ${formatList(shared.map(({ code }) => code))}`)] : []; }),
        ...peers.filter(({ record: other }) => !associates.some(({ id }) => id === other.id)).map(({ record: other, roleLabel }) => personLine(other, `${roleLabel}, ${group.name}`)),
        !associates.length && !peers.length && none("No associates on record."),
        past.length > 0 && readout([fact("Earlier or reported", compose("span", "link-row", ...past.map((name) => affiliationTag({ affiliation: name }))))]),
        ...(totals.length ? [heading("SANCTION TOTALS"), readout(totals.map(({ label: term, value, meta }) => fact(term, compose("span", "", value, element("small", "", meta)))))] : []),
        ...(photos.length || operation("image") ? [heading("IMAGES", operation("image", "Add"), Boolean(operation("image"))), images.gallery(photos, { label: record.name, onRemove: context.actions.onRemoveImage })] : []),
        ...context.extraBlocks.map((block) => renderBlock(block))
      ]
    });
  }

  function renderTrail() {
    trailEl.replaceChildren(...trail.flatMap((step, index) => {
      const last = index === trail.length - 1;
      const node = last ? element("strong", "", titleOf(step)) : linkButton(titleOf(step), `Back to ${titleOf(step)}`, () => step.open ? step.open() : go(step));
      if (last) node.setAttribute("aria-current", "page");
      return index ? [element("span", "", "›"), node] : [node];
    }));
  }

  function render() {
    const subject = { group: byId, person: findTargetById }[current().type]?.(current().id);
    if (current().type !== "directory" && !subject) {
      if (notice) return void bodyEl.replaceChildren(none(notice));
      trail.pop();
      return render();
    }
    const view = current();
    const listing = view.type === "directory";
    part(rootEl, "intro").textContent = text(canEdit() ? "watchtower.groups.manage" : "watchtower.groups");
    addEl.hidden = !canEdit() || !listing;
    trailEl.hidden = listing;
    for (const control of [kindEl, sortEl]) control.parentElement.hidden = !listing;
    renderTrail();
    bodyEl.className = listing ? "" : "dossier";
    bodyEl.replaceChildren(...{ directory: renderDirectory, group: renderGroup, person: renderPerson }[view.type](view, subject));
  }

  function restore() {
    render();
    if (current().scroll !== undefined) scrollTo({ top: current().scroll, behavior: "instant" });
  }

  function reveal(view, from) {
    if (from || !rootEl.checkVisibility()) trail = [home(), ...(from ? [{ type: "outside", ...from }] : [])];
    go(view);
  }

  function browse() {
    if (current().type !== "directory") trail = [home()];
    delete current().people;
    say("");
    render();
  }

  for (const control of [searchEl, kindEl, sortEl]) control.addEventListener("input", browse);
  addEl.addEventListener("click", () => forms.edit());
  addEventListener("scroll", () => { if (rootEl.checkVisibility()) current().scroll = scrollY; }, { passive: true });

  return {
    render: restore,
    refresh() {
      board = undefined;
      if (rootEl.checkVisibility()) render();
    },
    openGroup: (group, from) => reveal({ type: "group", id: group.id }, from),
    openPerson: (record, from) => reveal({ type: "person", id: record.id }, from),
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
      trail = [home()];
      notice = LOADING;
      searchEl.value = "";
      kindEl.value = "";
      sortEl.selectedIndex = 0;
      say("");
      bodyEl.replaceChildren();
    }
  };
}
