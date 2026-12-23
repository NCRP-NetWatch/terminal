import { compose, element } from "../../ui/dom.js";

const seat = ({ role, name, detail }) => compose("div", "facing-seat", element("span", "data-label", role), element("strong", "", name), detail && element("small", "", detail));
export const facing = (near, far) => compose("div", "facing", seat(near), seat(far));
