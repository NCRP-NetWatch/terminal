const KEY = "netwatch:background-dimmed";
const rootEl = document.documentElement;

export function installBackground(buttons) {
  const sync = () => { for (const button of buttons) button.ariaPressed = String(rootEl.hasAttribute("data-dimmed")); };
  const toggle = () => {
    const dimmed = rootEl.toggleAttribute("data-dimmed");
    sync();
    try {
      localStorage.setItem(KEY, dimmed ? "1" : "");
    } catch (error) {
      console.error("Could not keep the background setting", error);
    }
  };
  for (const button of buttons) button.addEventListener("click", toggle);
  sync();
}
