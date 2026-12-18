import { fetchText } from "./badges.js";
import { element } from "../ui/dom.js";

const fontCssUrl = () => document.querySelector('link[rel="stylesheet"][href^="https://fonts.googleapis.com/"]').href;

async function dataUrl(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load an export font (${response.status})`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(blob);
  });
}

async function embeddedFontCss() {
  const css = await fetchText(fontCssUrl());
  const urls = [...new Set(css.match(/https:[^)"']+/g))];
  const embedded = await Promise.all(urls.map(dataUrl));
  return urls.reduce((text, url, index) => text.replaceAll(url, embedded[index]), css);
}

let fonts;
async function makeExportSvg(svgText) {
  fonts ??= embeddedFontCss().catch((error) => {
    fonts = undefined;
    console.error("Could not embed the export fonts", error);
    return "";
  });
  const fontCss = await fonts;
  return svgText.replace("<defs>", () => `<defs><style>${fontCss}</style>`);
}

async function makePng(svgText) {
  const svgUrl = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = svgUrl;
    await image.decode();

    const [, , width, height] = svgText.match(/viewBox="([^"]+)"/)[1].split(/[\s,]+/).map(Number);
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create an image for the download");
    context.drawImage(image, 0, 0, width, height);

    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not convert the image to PNG"));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export async function downloadPng(svgText, name) {
  const url = URL.createObjectURL(await makePng(await makeExportSvg(svgText)));
  const link = Object.assign(element("a"), { href: url, download: `${name}.png` });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
