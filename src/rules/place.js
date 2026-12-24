import { NODES } from "../access.js";

const RESTRICTED = new Set(NODES.filter((node) => node.restricted).map(({ id }) => id));
export const hashOf = (place) => {
  const hidden = place.findIndex((id) => RESTRICTED.has(id));
  return `#/${(hidden < 0 ? place : place.slice(0, hidden)).join("/")}`;
};
export const placeIn = (hash) => /^#(\/[a-z]+)+$/.test(hash) ? hash.slice(2).split("/") : null;
