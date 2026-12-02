import { fetchText } from "../../badges/badges.js";

const FONT_CSS_URL = "https://fonts.googleapis.com/css2?family=Orbitron:wght@600;700;800";

async function dataUrl(url) {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(blob);
  });
}

async function embeddedFontCss() {
  const css = await fetchText(FONT_CSS_URL);
  const urls = [...new Set(css.match(/https:[^)"']+/g))];
  const embedded = await Promise.all(urls.map(dataUrl));
  return urls.reduce((text, url, index) => text.replaceAll(url, embedded[index]), css);
}

export async function makeBadgeExportSvg(svgText) {
  const fontCss = await embeddedFontCss().catch((error) => {
    console.error("Could not embed the badge font", error);
    return "";
  });
  return svgText.replace("<defs>", () => `<defs><style>${fontCss}</style>`);
}

export async function makePng(svgText) {
  const svgUrl = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = svgUrl;
    await image.decode();

    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 900;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create an image for the badge download");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not convert the badge to PNG"));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
